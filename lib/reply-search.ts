import { fromSearchHit, isAlgoliaSearchResponse, type AlgoliaHitRecord, type AlgoliaSearchResponse, type Item } from "./hn.ts";

export type ReplyRange = {
  through: number;
  after?: number;
  before?: { time: number; id: number };
};
export type SearchPage = AlgoliaSearchResponse;

type FilterOptions = { exact?: number; olderThan?: number };

export async function searchReplies(
  parents: number[],
  owner: string,
  range: ReplyRange,
  search: (params: URLSearchParams) => Promise<SearchPage>,
  scope: "parents" | "recent" = "parents",
): Promise<Item[]> {
  if (scope === "recent" && (range.after === undefined || range.through - range.after > 59))
    throw new Error("Recent reply searches require a bounded minute window.");
  const requested = new Set(parents);
  if (!parents.length) return [];
  const valid = (hit: AlgoliaHitRecord): Item | undefined => {
    const item = fromSearchHit(hit);
    if (
      item.type !== "comment" || !Number.isSafeInteger(item.id) || item.id <= 0 ||
      !Number.isSafeInteger(item.time) || !Number.isSafeInteger(item.parent) ||
      !requested.has(item.parent!) || !item.by || item.by === owner ||
      item.time > range.through || (range.after !== undefined && item.time < range.after)
    ) return undefined;
    return item;
  };
  const compare = (a: Item, b: Item) => b.time - a.time || b.id - a.id;
  const paramsFor = (page: number, options: FilterOptions) => {
    const numeric: (string | string[])[] = scope === "parents"
      ? [parents.map((id) => `parent_id=${id}`)] : [];
    if (options.exact !== undefined) numeric.push(`created_at_i=${options.exact}`);
    else {
      numeric.push(`created_at_i<=${options.olderThan ?? range.through}`);
      if (range.after !== undefined) numeric.push(`created_at_i>=${range.after}`);
    }
    return new URLSearchParams({
      tags: `comment,-author_${owner}`,
      numericFilters: JSON.stringify(numeric),
      hitsPerPage: "100",
      page: String(page),
    });
  };
  const fetchPages = async (options: FilterOptions, take?: number, tieSafe = false) => {
    const found: Item[] = [];
    let page = 0, nbPages = 1, nbHits = 0, fetched = 0;
    while (page < nbPages) {
      const result = await search(paramsFor(page, options));
      if (!isAlgoliaSearchResponse(result)) {
        throw new Error("Reply search provider returned an invalid response.");
      }
      nbPages = result.nbPages;
      nbHits = result.nbHits;
      fetched += result.hits.length;
      for (const hit of result.hits) {
        if (!hit || typeof hit !== "object") continue;
        const item = valid(hit);
        if (item) found.push(item);
      }
      found.sort(compare);
      const boundary = take !== undefined && found.length >= take ? found[take - 1].time : undefined;
      const rawLastTime = result.hits[result.hits.length - 1]?.created_at_i;
      const lastTime = typeof rawLastTime === "number" && Number.isFinite(rawLastTime) ? rawLastTime : NaN;
      const enough = boundary !== undefined && (!tieSafe || lastTime < boundary);
      page++;
      if (enough) break;
      if (page >= nbPages && fetched < nbHits) {
        throw new Error(`Reply search provider truncated results (${fetched} of ${nbHits} hits fetched); complete pagination is required.`);
      }
      if (!result.hits.length && fetched < nbHits) {
        throw new Error(`Reply search provider ended pagination early (${fetched} of ${nbHits} hits fetched).`);
      }
    }
    return found;
  };

  let gathered: Item[];
  if (range.before) {
    const exact = await fetchPages({ exact: range.before.time });
    const eligibleExact = exact.filter((item) => item.id < range.before!.id).sort(compare);
    const needed = Math.max(0, 25 - eligibleExact.length);
    const older = needed ? await fetchPages(
      { olderThan: range.before.time - 1 }, needed + 1, true,
    ) : [];
    gathered = [...eligibleExact, ...older];
  } else {
    gathered = await fetchPages({}, 26, true);
  }
  const unique = new Map<number, Item>();
  for (const item of gathered.sort(compare)) if (!unique.has(item.id)) unique.set(item.id, item);
  return [...unique.values()].sort(compare).slice(0, 25);
}
