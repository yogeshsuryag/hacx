export const homeFeeds = ["foryou", "following", "top", "new", "best", "ask", "show", "job"] as const;
export type FeedName = typeof homeFeeds[number];
export const exploreTypes = ["story", "comment"] as const;
export const exploreSorts = ["relevance", "new"] as const;
export const explorePeriods = ["all", "day", "week", "year"] as const;
export const findTabs = ["saved", "inbox"] as const;
export type ExploreType = typeof exploreTypes[number];
export type ExploreSort = typeof exploreSorts[number];
export type ExplorePeriod = typeof explorePeriods[number];
export type FindTab = typeof findTabs[number];
export type ExploreSearchState = { q: string; type: ExploreType; sort: ExploreSort; period: ExplorePeriod };
export type FindState = { q: string; tab?: FindTab };
export type View = { screen: string; id?: number; name?: string; q?: string; feed?: FeedName; type?: ExploreType; sort?: ExploreSort; period?: ExplorePeriod; tab?: string };

export const FEED_PATH = "/feed";
export const START_SEEN_KEY = "hacx-start-seen";
export const START_SEEN_COOKIE = "hacx_start_seen";

const exploreTabPattern = /^[a-z0-9-]{1,40}$/;
const legacyAppParams = new Set([
  "post", "user", "view", "feed", "article", "q", "type", "sort", "period", "tab", "share", "title", "text", "url", "login",
]);

export function exploreSearchState(view: Partial<ExploreSearchState> = {}): ExploreSearchState {
  return {
    q: typeof view.q === "string" ? view.q : "",
    type: exploreTypes.find((value) => value === view.type) || "story",
    sort: exploreSorts.find((value) => value === view.sort) || "relevance",
    period: explorePeriods.find((value) => value === view.period) || "all",
  };
}

export function homeFeed(value: unknown): FeedName | undefined {
  return homeFeeds.find((feed) => feed === value);
}

export function findTab(value: unknown): FindTab | undefined {
  return findTabs.find((tab) => tab === value);
}

export function findState(view: { q?: string; tab?: string } = {}): FindState {
  const tab = findTab(view.tab);
  return {
    q: typeof view.q === "string" ? view.q : "",
    ...(tab ? { tab } : {}),
  };
}

export function legacyFeedRedirect(params: Record<string, string | string[] | undefined>): string | null {
  let hasAppParam = false;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
    if (!values.length) continue;
    if (legacyAppParams.has(key)) hasAppParam = true;
    for (const entry of values) search.append(key, entry);
  }
  if (!hasAppParam) return null;
  const query = search.toString();
  return query ? `${FEED_PATH}?${query}` : FEED_PATH;
}

export function viewFromURL(search = location.search): View {
  const qIndex = search.indexOf("?");
  const normalized = search.startsWith("/") ? (qIndex >= 0 ? search.slice(qIndex) : "") : search;
  const p = new URLSearchParams(normalized);
  // Article is its own screen. It must win over `post=` so a reader URL never
  // collapses to a discussion, and the story id must survive a popstate.
  const article = Number(p.get("article") || (p.get("view") === "reader" ? p.get("post") : ""));
  if ((p.has("article") || p.get("view") === "reader") && Number.isSafeInteger(article) && article > 0) {
    return { screen: "reader", id: article };
  }
  if (p.get("view") === "reader") return { screen: "reader" };
  const id = Number(p.get("post"));
  if (p.has("post") && Number.isSafeInteger(id) && id > 0) return { screen: "post", id };
  if (p.has("user")) return { screen: "profile", name: p.get("user")! };
  const screen = p.get("view") || "home";
  const view: View = {
    screen,
    q: p.get("q") || "",
    feed: homeFeed(p.get("feed")),
  };
  if (screen === "explore") {
    const state = exploreSearchState({
      q: view.q,
      type: p.get("type") as ExploreType | null || undefined,
      sort: p.get("sort") as ExploreSort | null || undefined,
      period: p.get("period") as ExplorePeriod | null || undefined,
    });
    Object.assign(view, state);
    const tab = p.get("tab");
    if (tab && exploreTabPattern.test(tab)) view.tab = tab;
  } else if (screen === "find") {
    const tab = findTab(p.get("tab"));
    if (tab) view.tab = tab;
  }
  return view;
}

/** The Profile tab always resolves to the signed-in account's own profile. */
export function profileDestination(user: { id: string } | null | undefined): View {
  return user ? { screen: "profile", name: user.id } : { screen: "profile" };
}

export function viewFromSearchParams(params: Record<string, string | string[] | undefined>): View {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) search.set(key, first);
  }
  return viewFromURL(search.toString());
}

export function viewURL(view: View) {
  const p = new URLSearchParams();
  if (view.screen === "post") p.set("post", String(view.id));
  else if (view.screen === "reader") {
    p.set("view", "reader");
    if (view.id) p.set("article", String(view.id));
  }
  else if (view.screen === "profile" && view.name) p.set("user", view.name);
  else if (view.screen !== "home") p.set("view", view.screen);
  else if (view.feed) p.set("feed", view.feed);
  if (view.q) p.set("q", view.q);
  if (view.screen === "explore") {
    const state = exploreSearchState(view);
    if (state.type !== "story") p.set("type", state.type);
    if (state.sort !== "relevance") p.set("sort", state.sort);
    if (state.period !== "all") p.set("period", state.period);
    if (view.tab && exploreTabPattern.test(view.tab)) p.set("tab", view.tab);
  } else if (view.screen === "find") {
    const tab = findTab(view.tab);
    if (tab) p.set("tab", tab);
  }
  return p.size ? `${FEED_PATH}?${p}` : FEED_PATH;
}

export function rememberedHomeFeed(cookieHeader?: string): FeedName | undefined {
  try {
    const prefix = "hacx_home_feed=";
    const value = (cookieHeader ?? document.cookie).split(";")
      .map((part) => part.trim()).find((part) => part.startsWith(prefix));
    return homeFeed(value?.slice(prefix.length));
  } catch { return undefined; }
}

export function rememberHomeFeed(feed: FeedName) {
  try {
    document.cookie = `hacx_home_feed=${feed}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch { /* Navigation still works when preference cookies are disabled. */ }
}

export function rememberStartSeen() {
  try {
    document.cookie = `${START_SEEN_COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch { /* App entry still works when cookies are disabled. */ }
}
