export const homeFeeds = ["foryou", "following", "top", "new", "best", "ask", "show", "job"] as const;
export type FeedName = typeof homeFeeds[number];
export type View = { screen: string; id?: number; name?: string; q?: string; feed?: FeedName };

export function homeFeed(value: unknown): FeedName | undefined {
  return homeFeeds.find((feed) => feed === value);
}

export function viewFromURL(search = location.search): View {
  const p = new URLSearchParams(search);
  if (p.has("post")) return { screen: "post", id: Number(p.get("post")) };
  if (p.has("user")) return { screen: "profile", name: p.get("user")! };
  return {
    screen: p.get("view") || "home",
    q: p.get("q") || "",
    feed: homeFeed(p.get("feed")),
  };
}

export function viewURL(view: View) {
  const p = new URLSearchParams();
  if (view.screen === "post") p.set("post", String(view.id));
  else if (view.screen === "profile" && view.name) p.set("user", view.name);
  else if (view.screen !== "home") p.set("view", view.screen);
  else if (view.feed) p.set("feed", view.feed);
  if (view.q) p.set("q", view.q);
  return p.size ? `/?${p}` : "/";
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
