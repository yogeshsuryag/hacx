import { test } from "node:test";
import assert from "node:assert/strict";
import type { Item } from "../lib/hn.ts";
import { topics } from "../lib/hn.ts";
import { domainOf, kindOf, primaryTopic, topicsFor, KEYWORDS } from "../lib/foryou/classify.ts";
import {
  DAY_MS, HALF_LIFE_DAYS, MAX_EVENTS, STORAGE_KEY, buildProfile, decay, dwellWeight, emptyStore,
  loadStore, parseStore, pruneStore, recordSignal, resetStore, saveStore, undoNotInterested,
  type ForYouStore,
} from "../lib/foryou/signals.ts";
import {
  DOMAIN_GAP, DOMAIN_REPEAT_DECAY, EXPLORATION, MIN_REPEAT_FACTOR,
  hourSeed, isColdStart, mergeCandidates, rankForYou, rawQuality, repeatFactor, seededRandom,
} from "../lib/foryou/rank.ts";

const NOW = Date.UTC(2026, 10, 20, 12, 0, 0);
const sec = (hoursAgo: number) => Math.floor(NOW / 1000 - hoursAgo * 3600);
let nextId = 1000;
const story = (title: string, url: string | undefined, score = 100, hoursAgo = 3, descendants = 20, extra: Partial<Item> = {}): Item =>
  ({ id: nextId++, type: "story", title, url, score, time: sec(hoursAgo), descendants, ...extra });
const fakeStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), map };
};

// ---------- classify ----------
test("taxonomy covers exactly the Explore topics", () => {
  assert.deepEqual(Object.keys(KEYWORDS).sort(), [...topics].sort());
});
test("domainOf strips www and handles text posts", () => {
  assert.equal(domainOf("https://www.Nature.com/articles/x"), "nature.com");
  assert.equal(domainOf(undefined), "");
  assert.equal(domainOf("not a url"), "");
});
test("domain map, subdomains, keywords and Show/Ask HN", () => {
  assert.equal(primaryTopic(story("A new paper on sparse attention", "https://arxiv.org/abs/1")), "AI & ML");
  const gh = topicsFor(story("Show HN: A tiny terminal file manager", "https://github.com/a/b")).map(t => t.topic);
  assert.ok(gh.includes("Open source") && gh.includes("Programming"));
  assert.equal(primaryTopic(story("New zero-day in OpenSSH", "https://blog.example.com")), "Security");
  assert.equal(primaryTopic(story("Our seed round", "https://techcrunch.com/x")), "Startups");
  assert.deepEqual(topicsFor(story("Ask HN: What are you reading?", undefined)), [{ topic: "Programming", weight: 0.25 }]);
  assert.equal(kindOf(story("Ask HN: x", undefined)), "ask");
  assert.equal(kindOf(story("Show HN: x", "https://x.dev")), "show");
  assert.equal(kindOf({ type: "job", title: "We're hiring" }), "job");
});
test("matchedTopics is empty for unclassified stories", async () => {
  const { matchedTopics } = await import("../lib/foryou/classify.ts");
  assert.deepEqual(matchedTopics(story("Ask HN: What are you reading?", undefined)), []);
  assert.equal(matchedTopics(story("Rust 2.0 released", undefined))[0].topic, "Programming");
});
test("multi-label weights are normalised, strongest first", () => {
  const t = topicsFor(story("Running LLM inference on a Raspberry Pi GPU", "https://hackaday.com/x"));
  assert.equal(t[0].weight, 1);
  assert.ok(t.some(x => x.topic === "AI & ML") && t.some(x => x.topic === "Hardware"));
  assert.equal(t[0].topic, "Hardware"); // title + domain beats title alone
});

// ---------- signals ----------
test("decay halves every HALF_LIFE_DAYS", () => {
  assert.equal(decay(0), 1);
  assert.ok(Math.abs(decay(HALF_LIFE_DAYS * DAY_MS) - 0.5) < 1e-12);
  assert.ok(Math.abs(decay(2 * HALF_LIFE_DAYS * DAY_MS) - 0.25) < 1e-12);
});
test("dwell weight is 0 below 8s and caps at 3", () => {
  assert.equal(dwellWeight(7999), 0);
  assert.equal(dwellWeight(8000), 1);
  assert.equal(dwellWeight(19000), 2);
  assert.equal(dwellWeight(120000), 3);
});
test("recordSignal dedupes, keeps max dwell, tracks hidden and opened", () => {
  const s = story("Rust compiler internals", "https://rust-lang.org/x");
  let store = recordSignal(emptyStore(), s, "open_post", NOW);
  store = recordSignal(store, s, "open_post", NOW + 60_000);
  assert.equal(store.events.length, 1);
  assert.deepEqual(store.opened, [s.id]);
  store = recordSignal(store, s, "dwell", NOW, { dwellMs: 10_000 });
  store = recordSignal(store, s, "dwell", NOW + 1000, { dwellMs: 30_000 });
  store = recordSignal(store, s, "dwell", NOW + 2000, { dwellMs: 9_000 });
  assert.deepEqual(store.events.filter(e => e.type === "dwell").map(e => e.w), [3]);
  assert.equal(recordSignal(store, s, "dwell", NOW, { dwellMs: 100 }), store);
  store = recordSignal(store, s, "not_interested", NOW);
  assert.deepEqual(store.hidden, [s.id]);
  store = undoNotInterested(store, s.id);
  assert.deepEqual(store.hidden, []);
  assert.ok(!store.events.some(e => e.type === "not_interested"));
});
test("prune caps events and drops old ones", () => {
  let store = emptyStore();
  for (let i = 0; i < MAX_EVENTS + 50; i++) store = recordSignal(store, story(`Python tip ${i}`, undefined), "upvote", NOW - (MAX_EVENTS + 50 - i) * 1000);
  assert.equal(store.events.length, MAX_EVENTS);
  const old: ForYouStore = { ...emptyStore(), events: [{ t: NOW - 61 * DAY_MS, id: 1, type: "upvote", topics: ["Science"], domain: "", w: 5 }] };
  assert.equal(pruneStore(old, NOW).events.length, 0);
});
test("parseStore rejects junk and wrong versions", () => {
  assert.deepEqual(parseStore(null), emptyStore());
  assert.deepEqual(parseStore({ v: 2, events: [] }), emptyStore());
  const parsed = parseStore({ v: 1, events: [{ t: 1, id: 2, type: "bogus", topics: [], domain: "", w: 1 }, { t: 1, id: 3, type: "share", topics: ["a", "b", "c"], domain: "x", w: 5 }], hidden: [1, "x"], opened: "no" });
  assert.equal(parsed.events.length, 1);
  assert.deepEqual(parsed.events[0].topics, ["a", "b"]);
  assert.deepEqual(parsed.hidden, [1]);
  assert.deepEqual(parsed.opened, []);
});
test("load/save/reset round-trip through storage", () => {
  const storage = fakeStorage();
  const store = recordSignal(emptyStore(), story("CSS grid tricks", "https://css-tricks.com/x"), "bookmark", NOW);
  saveStore(storage, store);
  assert.deepEqual(loadStore(storage), store);
  assert.deepEqual(resetStore(storage), emptyStore());
  assert.equal(storage.map.has(STORAGE_KEY), false);
  storage.setItem(STORAGE_KEY, "{not json");
  assert.deepEqual(loadStore(storage), emptyStore());
});
test("profile: follow prior, decay, domain affinity, negative evidence", () => {
  const sci = story("Quantum error correction milestone", "https://quantamagazine.org/x");
  let store = emptyStore();
  store = recordSignal(store, sci, "bookmark", NOW - HALF_LIFE_DAYS * DAY_MS);
  const p = buildProfile(store, ["Design"], NOW);
  assert.equal(p.topics.Design, 0.6);
  assert.ok(Math.abs(p.topics.Science - Math.round(Math.tanh(3 / 10) * 1e4) / 1e4) < 1e-9); // 6 * 0.5 = 3
  assert.ok(p.domains["quantamagazine.org"] > 0);
  const neg = recordSignal(emptyStore(), story("Another crypto token", "https://spam.example"), "not_interested", NOW);
  assert.ok(buildProfile(neg, [], NOW).domains["spam.example"] < -0.8);
});

// ---------- rank ----------
const emptyProfile = () => buildProfile(emptyStore(), [], NOW);
test("raw quality follows HN gravity", () => {
  const fresh = story("a", undefined, 50, 1), old = story("b", undefined, 50, 20);
  assert.ok(rawQuality(fresh, NOW) > rawQuality(old, NOW));
  assert.ok(rawQuality(story("c", undefined, 200, 5), NOW) > rawQuality(story("d", undefined, 20, 5), NOW));
  assert.ok(rawQuality(story("e", undefined, 1, 0, 0), NOW) > 0);
});
test("mergeCandidates dedupes and applies age rules", () => {
  const a = story("Fresh", undefined, 10, 1), old = story("Old", undefined, 500, 100), stale = story("Stale low", undefined, 1, 5);
  const merged = mergeCandidates([{ items: [a, old, stale] }, { items: [a, old], evergreen: true }, { items: [{ ...a, id: 9, type: "comment" }, { ...a, id: 10, dead: true }] }], NOW);
  assert.deepEqual(merged.map(i => i.title), ["Fresh", "Old"]);
});
test("cold start ranks by quality only and carries no reasons", () => {
  const pool = [story("Low", "https://a.com", 10, 3), story("High", "https://b.com", 400, 3), story("Mid", "https://c.com", 100, 3)];
  const profile = emptyProfile();
  assert.ok(isColdStart(profile));
  const ranked = rankForYou(pool, profile, { now: NOW, seed: 1 });
  assert.deepEqual(ranked.map(r => r.item.title), ["High", "Mid", "Low"]);
  assert.ok(ranked.every(r => r.reason === undefined && !r.explore));
  // Ties keep the candidate (HN) order.
  const tie = [story("T1", "https://t1.com", 50, 3), story("T2", "https://t2.com", 50, 3), story("T3", "https://t3.com", 50, 3)];
  assert.deepEqual(rankForYou(tie, profile, { now: NOW, seed: 1 }).map(r => r.item.title), ["T1", "T2", "T3"]);
});
test("following a topic lifts equal-quality matching stories", () => {
  const pool = [story("Database indexing deep dive", "https://a.com", 100, 3), story("Kerning and typography", "https://b.com", 100, 3), story("New telescope images", "https://c.com", 100, 3)];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), ["Design"], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.equal(ranked[0].item.title, "Kerning and typography");
  assert.equal(ranked[0].reason, "Because you follow Design");
});
test("not interested removes the post and demotes its domain", () => {
  const bad = story("Some launch", "https://spam.example/1", 300, 2);
  const sibling = story("Another launch", "https://spam.example/2", 300, 2);
  const other = story("Plain news", "https://fine.example/1", 150, 2);
  const store = recordSignal(emptyStore(), bad, "not_interested", NOW);
  const ranked = rankForYou([bad, sibling, other], buildProfile(store, ["Startups"], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.ok(!ranked.some(r => r.item.id === bad.id));
  assert.equal(ranked[0].item.id, other.id);
});
test("diversity: no more than 2 same topic in a row, never same domain twice", () => {
  const pool = [
    ...Array.from({ length: 6 }, (_, i) => story(`LLM agents part ${i}`, `https://ai${i}.example`, 300 - i, 2)),
    ...Array.from({ length: 3 }, (_, i) => story(`Telescope finding ${i}`, `https://sci${i}.example`, 50, 2)),
    story("GPU news one", "https://same.example/1", 290, 2), story("GPU news two", "https://same.example/2", 289, 2),
  ];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), ["AI & ML"], NOW), { now: NOW, seed: 7, exploration: 0 });
  for (let i = 1; i < ranked.length; i++) if (ranked[i].domain) assert.notEqual(ranked[i].domain, ranked[i - 1].domain);
  // Runs only exceed 2 once the pool has nothing else left.
  const firstNine = ranked.slice(0, 9).map(r => r.topic);
  for (let i = 2; i < firstNine.length; i++) assert.ok(!(firstNine[i] === firstNine[i - 1] && firstNine[i] === firstNine[i - 2]), firstNine.join(","));
});
test("exploration ≈15% with a fixed seed, deterministic, outside top topics", () => {
  const pool = Array.from({ length: 200 }, (_, i) => i % 4 === 0
    ? story(`Telescope finding ${i}`, `https://s${i}.example`, 60 + (i % 7), 2 + (i % 5))
    : story(`Postgres tuning ${i}`, `https://p${i}.example`, 80 + (i % 11), 2 + (i % 5)));
  const profile = buildProfile(emptyStore(), ["Programming"], NOW);
  const a = rankForYou(pool, profile, { now: NOW, seed: 42 });
  const b = rankForYou(pool, profile, { now: NOW, seed: 42 });
  assert.deepEqual(a.map(r => r.item.id), b.map(r => r.item.id));
  const explored = a.slice(0, 100).filter(r => r.explore);
  assert.ok(explored.length >= 8 && explored.length <= 24, `explored ${explored.length}`);
  assert.ok(explored.every(r => r.topic !== "Programming" && r.reason === "Something different"));
  assert.ok(Math.abs(EXPLORATION - 0.15) < 1e-9);
});
test("opened posts are demoted, seeded RNG and hour seed are stable", () => {
  const x = story("Python packaging", "https://x.example", 100, 3), y = story("Python typing", "https://y.example", 100, 3);
  const store = recordSignal(emptyStore(), x, "open_post", NOW);
  const ranked = rankForYou([x, y], buildProfile(store, ["Programming"], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.equal(ranked[0].item.id, y.id);
  const r1 = seededRandom(5), r2 = seededRandom(5);
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  assert.equal(hourSeed(NOW), hourSeed(NOW + 59 * 60_000));
});
test("learned reading lifts a topic and labels it", () => {
  let store = emptyStore();
  for (let i = 0; i < 6; i++) store = recordSignal(store, story(`Mars telescope update ${i}`, `https://n${i}.example`), "open_post", NOW - i * 3_600_000);
  const pool = [story("Quantum telescope result", "https://new.example", 80, 3), story("Rewriting our API in Go", "https://go.example", 100, 3)];
  const profile = buildProfile(store, [], NOW);
  assert.ok(!isColdStart(profile));
  const ranked = rankForYou(pool, profile, { now: NOW, seed: 3, exploration: 0 });
  assert.equal(ranked[0].topic, "Science");
  assert.equal(ranked[0].reason, "Because you read Science stories");
});
test("repeatFactor decays monotonically and respects its floor", () => {
  assert.equal(repeatFactor(0, DOMAIN_REPEAT_DECAY), 1);
  assert.equal(repeatFactor(-2, DOMAIN_REPEAT_DECAY), 1);
  assert.equal(repeatFactor(1, DOMAIN_REPEAT_DECAY), DOMAIN_REPEAT_DECAY);
  assert.ok(repeatFactor(2, DOMAIN_REPEAT_DECAY) < repeatFactor(1, DOMAIN_REPEAT_DECAY));
  assert.equal(repeatFactor(20, DOMAIN_REPEAT_DECAY), MIN_REPEAT_FACTOR);
});
test("liked domain cannot dominate alternating top slots", () => {
  let store = emptyStore();
  for (let i = 0; i < 6; i++) store = recordSignal(store, story(`Fav post ${i}`, `https://fav.example/${i}`), "upvote", NOW - i * 3_600_000);
  const pool = [
    ...Array.from({ length: 5 }, (_, i) => story(`Update ${i}`, `https://fav.example/s${i}`, 100, 3)),
    ...Array.from({ length: 5 }, (_, i) => story(`Note ${i}`, `https://other${i}.example/p`, 100, 3)),
  ];
  const ranked = rankForYou(pool, buildProfile(store, [], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.equal(ranked[0].domain, "fav.example");
  const favInTopFive = ranked.slice(0, 5).filter(r => r.domain === "fav.example").length;
  assert.ok(favInTopFive <= 2, `expected <= 2 fav items in top 5, got ${favInTopFive}`);
  const favIndexes = ranked.map((r, i) => r.domain === "fav.example" ? i : -1).filter(i => i >= 0);
  assert.ok(favIndexes[1] - favIndexes[0] > DOMAIN_GAP, `gap was ${favIndexes[1] - favIndexes[0]}`);
});
test("author repeat dominance is spaced across distinct domains", () => {
  const pool = [
    story("Rust guide one", "https://one.example/1", 100, 3, 20, { by: "Alice" }),
    story("Rust guide two", "https://two.example/2", 99, 3, 20, { by: "alice" }),
    story("Rust guide three", "https://three.example/3", 98, 3, 20, { by: "ALICE" }),
    story("Go guide", "https://four.example/4", 90, 3, 20, { by: "bob" }),
    story("Python guide", "https://five.example/5", 89, 3, 20, { by: "carol" }),
  ];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), ["Programming"], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.deepEqual(ranked.slice(0, 3).map(r => r.item.by?.toLowerCase()), ["alice", "bob", "carol"]);
  // Original HN scores remain untouched.
  assert.equal(ranked[0].item.score, 100);
});
test("tiered fallback avoids adjacent domain repeats when window cannot be met", () => {
  const pool = [
    ...Array.from({ length: 4 }, (_, i) => story(`Alpha ${i}`, `https://alpha.example/${i}`, 100 - i, 3)),
    story("Beta 0", "https://beta.example/0", 80, 3),
    story("Beta 1", "https://beta.example/1", 79, 3),
  ];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), [], NOW), { now: NOW, seed: 1, exploration: 0 });
  // Even though domainGap (3) cannot be satisfied after the first two slots,
  // Tier 1 still prevents placing beta.example/0 and beta.example/1 back-to-back.
  for (let i = 0; i < 4; i++) assert.notEqual(ranked[i].domain, ranked[i + 1].domain);
  assert.deepEqual(ranked.slice(0, 4).map(r => r.domain), ["alpha.example", "beta.example", "alpha.example", "beta.example"]);
});
test("standout high-score story still beats weaker repeat-free item once gap passes", () => {
  const pool = [
    story("Major release", "https://big.example/1", 500, 2),
    story("Minor note one", "https://m1.example", 40, 2),
    story("Minor note two", "https://m2.example", 39, 2),
    story("Minor note three", "https://m3.example", 38, 2),
    story("Second major release", "https://big.example/2", 480, 2),
    story("Minor note four", "https://m4.example", 37, 2),
  ];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), [], NOW), { now: NOW, seed: 1, exploration: 0 });
  assert.equal(ranked[0].item.title, "Major release");
  assert.equal(ranked[4].item.title, "Second major release");
  assert.equal(ranked[4].item.score, 480);
});
test("combined domain and author repeat decay respects MIN_REPEAT_FACTOR", () => {
  let store = emptyStore();
  for (let i = 0; i < 6; i++) store = recordSignal(store, story(`CSS layout ${i}`, `https://css${i}.example`), "upvote", NOW - i * 3_600_000);
  const pool = [
    ...Array.from({ length: 4 }, (_, i) => story(`Rust release ${i}`, `https://alice.example/${i}`, 500, 2, 20, { by: "alice" })),
    ...Array.from({ length: 10 }, (_, i) => story(
      i % 2 === 0 ? `Telescope result ${i}` : `RISC-V benchmark ${i}`,
      `https://other${i}.example/${i}`,
      80,
      2,
      20,
      { by: `author${i}` },
    )),
  ];
  const ranked = rankForYou(pool, buildProfile(store, [], NOW), { now: NOW, seed: 1, exploration: 0 });
  for (const idx of [0, 4, 8, 12]) assert.equal(ranked[idx].domain, "alice.example");
  assert.equal(ranked[12].item.score, 500);
});
test("text posts without domains still space repeated authors deterministically", () => {
  const pool = [
    story("Ask HN: One", undefined, 100, 3, 20, { by: "alice" }),
    story("Ask HN: Two", undefined, 99, 3, 20, { by: "Alice" }),
    story("Ask HN: Three", undefined, 90, 3, 20, { by: "bob" }),
    story("Ask HN: Four", undefined, 89, 3, 20, { by: "carol" }),
  ];
  const profile = buildProfile(emptyStore(), [], NOW);
  const a = rankForYou(pool, profile, { now: NOW, seed: 1, exploration: 0 });
  const b = rankForYou(pool, profile, { now: NOW, seed: 1, exploration: 0 });
  assert.deepEqual(a.map(r => r.item.id), b.map(r => r.item.id));
  assert.deepEqual(a.slice(0, 3).map(r => r.item.by?.toLowerCase()), ["alice", "bob", "carol"]);
  assert.equal(a[3].item.by?.toLowerCase(), "alice");
});
test("non-finite diversity options fall back to defaults", () => {
  const pool = [
    story("Alpha one", "https://alpha.example/1", 100, 2, 20, { by: "a" }),
    story("Alpha two", "https://alpha.example/2", 99, 2, 20, { by: "b" }),
    story("Beta one", "https://beta.example/1", 90, 2, 20, { by: "c" }),
  ];
  const ranked = rankForYou(pool, buildProfile(emptyStore(), [], NOW), {
    now: NOW, seed: 1, exploration: 0, domainGap: Number.NaN, authorGap: Number.POSITIVE_INFINITY, maxTopicRun: Number.NaN,
  });
  assert.deepEqual(ranked.map(r => r.domain), ["alpha.example", "beta.example", "alpha.example"]);
});

// ---------- source ----------
test("loadForYouPage pools live feeds, dedupes across pages and survives a failed feed", async () => {
  const { loadForYouPage, forYouSources } = await import("../lib/foryou/source.ts");
  assert.deepEqual(forYouSources(0).map(s => s.feed), ["top", "best", "new", "show", "ask"]);
  assert.deepEqual(forYouSources(2).map(s => s.feed), ["top", "best"]);
  const a = story("Kernel scheduling notes", "https://k.example", 200, 2), b = story("Typography in CSS", "https://t.example", 150, 2), c = story("Old classic", "https://o.example", 900, 200);
  const calls: string[] = [];
  const read = async <T,>(path: string) => {
    calls.push(path);
    if (path.includes("feed=top")) return { items: [a, b], more: true } as T;
    if (path.includes("feed=best")) return { items: [c, a] } as T;
    if (path.includes("feed=new")) throw new Error("boom");
    return { items: [] } as T;
  };
  const served = new Set<number>();
  const page0 = await loadForYouPage(0, ["Design"], { read, now: NOW, storage: fakeStorage(), served });
  assert.equal(calls.length, 5);
  assert.deepEqual(new Set(page0.items.map(i => i.id)), new Set([a.id, b.id, c.id]));
  assert.equal(page0.items[0].id, b.id);
  assert.equal(page0.reasons[b.id], "Because you follow Design");
  assert.equal(page0.more, true);
  const page1 = await loadForYouPage(1, ["Design"], { read, now: NOW, storage: fakeStorage(), served });
  assert.equal(page1.items.length, 0);
  await assert.rejects(loadForYouPage(0, [], { read: async () => { throw new Error("down"); }, now: NOW, storage: fakeStorage() }));
});

// ---------- client glue ----------
test("trackSignal persists stories only; undo and reset work", async () => {
  const { trackSignal, undoNotInterestedSignal, isHiddenForYou, resetForYou, forYouEventCount } = await import("../lib/foryou/client.ts");
  const storage = fakeStorage();
  const s = story("WebAssembly GC lands", "https://v8.dev/x");
  trackSignal(s, "upvote", { storage, now: NOW });
  trackSignal({ ...s, id: 5, type: "comment" }, "upvote", { storage, now: NOW });
  assert.equal(forYouEventCount(storage), 1);
  trackSignal(s, "not_interested", { storage, now: NOW, silent: true });
  assert.equal(isHiddenForYou(s.id, storage), true);
  undoNotInterestedSignal(s.id, storage);
  assert.equal(isHiddenForYou(s.id, storage), false);
  resetForYou(storage);
  assert.equal(forYouEventCount(storage), 0);
});
