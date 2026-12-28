import { env } from "cloudflare:workers";
import { apiError, database, discardUnreadBody, e2eSession, hash, hnFetch, readBody, requireOrigin, session } from "@/lib/account";
import {
  getItem,
  isAlgoliaSearchResponse,
  parseAlgoliaObjectId,
  upstream,
  type AlgoliaSearchResponse,
  type HNUser,
} from "@/lib/hn";
import { publish, PublicationError } from "@/lib/hn-publication";
import { publicationStore } from "@/lib/publication-store";
import type { PublicationInput } from "@/lib/publication-types";
import { enforceRateLimit } from "@/lib/rate-limit";

async function indexedCandidates(owner: string, since: number, through: number, input: PublicationInput) {
  const ids: number[] = [];
  let page = 0, pages = 1, fetched = 0, total = 0;
  while (page < pages) {
    const filters = [`created_at_i>=${since}`, `created_at_i<=${through}`];
    if (input.action === "reply") filters.push(`parent_id=${input.id}`);
    const params = new URLSearchParams({ tags: `author_${owner},${input.action === "reply" ? "comment" : "story"}`,
      numericFilters: JSON.stringify(filters), hitsPerPage: "100", page: String(page) });
    const data = await upstream<AlgoliaSearchResponse | null>(
      `https://hn.algolia.com/api/v1/search_by_date?${params}`, 60000, true,
    );
    if (!isAlgoliaSearchResponse(data)) throw new Error("Publication search is incomplete.");
    pages = data.nbPages; total = data.nbHits; fetched += data.hits.length;
    for (const hit of data.hits) {
      const id = hit && typeof hit === "object" ? parseAlgoliaObjectId(hit.objectID) : null;
      if (id !== null) ids.push(id);
    }
    page++;
    if (!data.hits.length && fetched < total) throw new Error("Publication search is incomplete.");
  }
  if (fetched < total) throw new Error("Publication search is incomplete.");
  return ids;
}
export async function POST(req: Request) {
  try {
    const limited = await enforceRateLimit(req, "account");
    if (limited) return limited;
    try { requireOrigin(req); } catch (error) { return apiError(error, 403); }
    let body;
    try { body = await readBody(req, 50000); } catch (error) { return apiError(error); }
    const fake = e2eSession(req);
    if (fake) {
      if (body.owner !== fake.username) return apiError(new Error("The signed-in account has changed. Please reload Hacx."), 401);
      const fixture = env.HACX_HN_FIXTURE_URL;
      if (!fixture) return apiError(new Error("E2E fixture is unavailable."), 503);
      const response = await fetch(new URL("/e2e/publish", fixture), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      if (!response.ok) return apiError(new Error("E2E fixture rejected the publication."), 503);
      return Response.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
    }
    const current = await session(req);
    if (!current || body.owner !== current.username)
      return apiError(new Error("Sign in to the same Hacker News account to check or publish this draft."), 401);
    const result = await publish(current.username, body.key, body.input, body.check === true, {
      store: publicationStore(database()), fingerprint: hash,
      submitted: async owner => {
        const user = await upstream<HNUser | null>(
          `https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(owner)}.json`, 60000, true,
        );
        return Array.isArray(user?.submitted) ? user.submitted : [];
      },
      candidates: indexedCandidates,
      item: id => getItem(id, true),
      page: (url, fields) => hnFetch(url, current.hn_cookie, fields),
      confirmDelays: [500, 1000],
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error, error instanceof PublicationError ? error.status : error instanceof TypeError ? 400 : 503); }
  finally { await discardUnreadBody(req); }
}
