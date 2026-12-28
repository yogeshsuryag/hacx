import assert from "node:assert/strict";
import test from "node:test";
import { searchReplies, type SearchPage } from "../lib/reply-search.ts";

const hit = (id: number, time: number, parent = 1, author = "alice") => ({
  objectID: String(id), comment_text: `comment ${id}`, created_at_i: time,
  parent_id: parent, author,
});

function index(records: Record<string, unknown>[], pageSize = 7, reported?: (real: SearchPage, page: number) => SearchPage) {
  return async (params: URLSearchParams): Promise<SearchPage> => {
    const page = Number(params.get("page"));
    const tags = params.get("tags")!;
    const filters = JSON.parse(params.get("numericFilters")!) as (string | string[])[];
    const parentFilter = filters.find(Array.isArray);
    const parents = parentFilter?.map((f) => Number(f.split("=")[1]));
    const matching = records.filter((r) => {
      const parent = Number(r.parent_id), time = Number(r.created_at_i);
      if ((parents && !parents.includes(parent)) || !tags.includes("comment")) return false;
      if (tags.includes(`-author_${String(r.author)}`)) return false;
      return filters.every((f) => {
        if (Array.isArray(f)) return true;
        const [field, op, raw] = f.match(/^(\w+)(<=|>=|=)(-?\d+)$/)!.slice(1);
        const value = field === "created_at_i" ? time : parent, n = Number(raw);
        return op === "<=" ? value <= n : op === ">=" ? value >= n : value === n;
      });
    });
    matching.sort((a, b) => Number(b.created_at_i) - Number(a.created_at_i) || Number(a.objectID) - Number(b.objectID));
    const real = { hits: matching.slice(page * pageSize, (page + 1) * pageSize), nbHits: matching.length, nbPages: Math.ceil(matching.length / pageSize) };
    return reported ? reported(real, page) : real;
  };
}

test("gets newest 25 across equal-time pages, sorting IDs descending", async () => {
  const records = Array.from({ length: 40 }, (_, i) => hit(i + 1, 500));
  const result = await searchReplies([1], "owner", { through: 500 }, index(records));
  assert.deepEqual(result.map((x) => x.id), Array.from({ length: 25 }, (_, i) => 40 - i));
});

test("before cursor continuation has no gaps or duplicates across a timestamp tie", async () => {
  const records = Array.from({ length: 40 }, (_, i) => hit(i + 1, 500)).concat(hit(41, 499));
  const search = index(records);
  const first = await searchReplies([1], "owner", { through: 500 }, search);
  const next = await searchReplies([1], "owner", { through: 500, before: { time: first[24].time, id: first[24].id } }, search);
  assert.deepEqual(first.map((x) => x.id), Array.from({ length: 25 }, (_, i) => 40 - i));
  assert.deepEqual(next.map((x) => x.id), [15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,41]);
  assert.equal(new Set([...first, ...next].map((x) => x.id)).size, first.length + next.length);
});

test("enforces inclusive range, requested parent and owner; ignores malformed hits", async () => {
  const records = [hit(1, 10), hit(2, 9), hit(3, 8, 2), hit(4, 10, 1, "owner"),
    { ...hit(5, 10), objectID: "bad" }, { ...hit(6, 10), parent_id: "bad" }, hit(7, 11)];
  const result = await searchReplies([1], "owner", { after: 9, through: 10 }, index(records));
  assert.deepEqual(result.map((x) => x.id), [1, 2]);
});

test("throws when provider reports inaccessible results", async () => {
  const records = Array.from({ length: 30 }, (_, i) => hit(i + 1, 100 - i));
  const search = index(records, 7, (real, page) => page === 0 ? { ...real, nbPages: 1 } : real);
  await assert.rejects(searchReplies([1], "owner", { through: 100 }, search), /truncated results/);
});


test("recent minute searches filter ownership locally without huge parent filters", async () => {
  const records = [hit(1, 100, 1), hit(2, 100, 999), hit(3, 70, 2)];
  let calls = 0;
  const result = await searchReplies([1, 2], "owner", { after: 60, through: 119 }, async (p) => {
    calls++;
    assert.ok(!p.get("numericFilters")!.includes("parent_id"));
    return index(records)(p);
  }, "recent");
  assert.equal(calls, 1);
  assert.deepEqual(result.map(x => x.id), [1, 3]);
  await assert.rejects(searchReplies([1], "owner", { through: 120 }, index(records), "recent"), /bounded minute/);
});

test("a complete newest prefix is valid even when older provider results are capped", async () => {
  const records = Array.from({ length: 110 }, (_, i) => hit(i + 1, 200 - i));
  const result = await searchReplies([1], "owner", { through: 200 }, index(records, 100,
    real => ({ ...real, nbPages: 1 })));
  assert.equal(result.length, 25);
  assert.equal(result[0].id, 1);
  assert.equal(result[24].id, 25);
});

test("rejects malformed search responses instead of trusting missing counts or hits", async () => {
  await assert.rejects(
    searchReplies([1], "owner", { through: 100 }, async () => null as unknown as SearchPage),
    /invalid response/,
  );
  await assert.rejects(
    searchReplies([1], "owner", { through: 100 }, async () => ({ hits: [], nbHits: NaN, nbPages: 1 })),
    /invalid response/,
  );
});

test("a trailing null timestamp or empty page does not end pagination early", async () => {
  let page = 0;
  await assert.rejects(
    searchReplies([1], "owner", { through: 500 }, async () => {
      page++;
      if (page === 1) {
        return {
          hits: [
            ...Array.from({ length: 26 }, (_, i) => hit(i + 1, 500 - i)),
            { ...hit(99, 400), created_at_i: null },
          ],
          nbHits: 30,
          nbPages: 3,
        };
      }
      return { hits: [], nbHits: 30, nbPages: 3 };
    }),
    /ended pagination early/,
  );
  assert.equal(page, 2);
});
