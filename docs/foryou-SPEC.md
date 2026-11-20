# For You — ranking spec (lead-designed; core implemented in lib/foryou/*)

Local-first: everything runs in the browser. No server profile, nothing about
what you like leaves the device. Pure functions take `now`/`seed` as params.

## Files (implemented by the lead, commit "Add For you ranking core")
| File | Exports |
|---|---|
| lib/foryou/classify.ts | `KEYWORDS`, `DOMAINS`, `domainOf(url?) => string`, `kindOf(item) => "story"\|"show"\|"ask"\|"job"\|"other"`, `topicsFor(item) => {topic, weight}[]`, `matchedTopics(item)`, `primaryTopic(item)` |
| lib/foryou/signals.ts | `STORAGE_KEY="hacx-foryou-v1"`, `SIGNAL_WEIGHTS`, `type SignalType`, `type ForYouStore`, `type AffinityProfile`, `emptyStore()`, `parseStore(raw)`, `pruneStore(store, now)`, `recordSignal(store, item, type, now, {dwellMs?})`, `undoNotInterested(store, id)`, `buildProfile(store, followed, now)`, `dwellWeight(ms)`, `decay(ageMs)`, `loadStore(storage)`, `saveStore(storage, store)`, `resetStore(storage)` |
| lib/foryou/rank.ts | `rawQuality(item, now)`, `mergeCandidates(sources, now)`, `rankForYou(candidates, profile, {now, seed, exploration?, maxTopicRun?}) => RankedItem[]`, `isColdStart(profile)`, `topicAffinity(item, profile)`, `seededRandom(seed)`, `hourSeed(now)` |
| lib/foryou/source.ts | `forYouSources(page)`, `loadForYouPage(page, followed, {read, fresh?, now?, storage?, served?}) => {items, more, reasons}` |
| lib/foryou/client.ts | `trackSignal(item, type, {dwellMs?})`, `undoNotInterestedSignal(id)`, `isHiddenForYou(id)`, `resetForYou()`, `forYouEventCount()`, `FORYOU_CHANGED` — the only API UI code uses |
| lib/feed-source.ts | `loadHomeFeed("foryou", …)` now calls `loadForYouPage`; `HomeFeedPage.reasons?: Record<id, string>` |
| tests/foryou.test.ts | 23 deterministic unit tests |

## Taxonomy
The 8 existing topics (lib/hn.ts `topics`): AI & ML, Programming, Startups, Science, Design, Open source, Security, Hardware.
- Title keyword regex per topic (`KEYWORDS`) → +1.0 per matched topic ("Show/Ask/Tell HN:" prefix stripped first).
- Domain map (`DOMAINS`, subdomains match parents, "www." stripped) → +0.8 per mapped topic. e.g. github/gitlab/codeberg → Open source + Programming; arxiv → AI & ML + Science; openai/anthropic/huggingface → AI & ML; nature/science.org/quantamagazine → Science; krebsonsecurity/bleepingcomputer/schneier → Security; techcrunch/ycombinator/paulgraham → Startups; anandtech/tomshardware/servethehome/hackaday → Hardware; smashingmagazine/figma → Design; rust-lang/go.dev/python.org/MDN/lwn → Programming.
- Show HN: +0.4 Programming (+0.4 Open source on a forge).
- Weights normalised so the strongest = 1; ties in taxonomy order. Nothing matched → `[{Programming, 0.25}]` (fallback). `matchedTopics` returns `[]` for the fallback so unclassified stories never teach topic affinity (their domain still learns).

## Signals (implicit + explicit)
| signal | weight |
|---|---|
| open_post | +3 |
| open_link | +4 |
| dwell | 0 if <8s; 1 at 8s → 3 at ≥30s (linear) |
| expand_comments | +2 |
| upvote | +5 |
| bookmark | +6 |
| share | +5 |
| show_more ("Show more like this") | +8 |
| quick_skip (fully visible < 1s then scrolled past) | −0.5 |
| not_interested | −10 and the id is hidden forever (undo available) |
- Event: `{t: ms, id, type, topics: string[≤2] (primary first), domain, w}`.
- Dedupe: same id+type within 30 min counts once (dwell keeps the max).
- Storage `localStorage["hacx-foryou-v1"]` = `{v:1, events[], hidden: id[], opened: id[]}`; ≤500 events, events older than 60 days dropped, ≤500 ids per list. Invalid/foreign versions → empty store.
- Followed topics are NOT in this store: they are `prefs.interests` (synced prefs). "Reset For You" clears the store only.

## Affinity
- decay(age) = 0.5^(ageDays / 14)  (14-day half-life)
- topicRaw[t] = Σ w·decay (primary topic ×1, secondary ×0.5)
- topicAff[t] = clamp(tanh(topicRaw/10) + (followed ? 0.6 : 0), −1, 1)
- domainAff[d] = tanh(Σ w·decay / 6)
- cold start = no followed topics and < 5 live events.

## Score
- rawQ = (max(P−1,0) + 0.5·min(C, 2P+10) + 1) / (ageH + 2)^1.8   (HN gravity; P points, C comments)
- q = sqrt(rawQ / max rawQ in pool)  ∈ [0,1]
- ta = Σ topicWeight·topicAff / Σ topicWeight;  da = domainAff (0 for text posts/unknown)
- m = clamp(1 + 1.5·ta + 0.7·da, 0.15, 3); ×0.6 if already opened
- score = q·m (cold start: q). Hidden ids removed.
- Ties keep candidate order (HN's own order).

## Ordering
Greedy by score with:
- Diversity: never the same domain twice in a row (text posts exempt); never more than 2 consecutive stories with the same primary topic. If nothing fits, take the best remaining.
- Exploration 15%: each slot, with seeded probability 0.15 (not in cold start), take the best-*quality* story whose primary topic is not one of the person's top-3 positive topics; labelled "Something different".
- Seed = hourSeed(now) + page (stable within an hour).

## Reasons (shown in the existing reason label)
explore → "Something different"; primary topic followed → "Because you follow {topic}"; topicAff ≥ 0.3 → "Because you read {topic} stories"; domainAff ≥ 0.3 → "Because you read {domain}"; cold start → none.

## Candidate pool (live HN only, via the existing cached /api/hn client)
- page 0: top, best, new, show, ask (page 0 of each, in parallel; a failing feed is skipped; all failing → error).
- page n>0: top, best page n.
- Dedupe by id (first wins), drop dead/deleted/comments/jobs; new/show/ask stories older than 72 h dropped (top/best exempt); <3 points and older than 2 h dropped.
- A session-level `served` set (reset at page 0) prevents repeats across pages.
- The old Algolia "archive" splice is removed.
