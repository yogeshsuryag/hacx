export function decode(s: string) {
  const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" };
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, name: string) => {
    if (!name.startsWith("#")) return named[name.toLowerCase()] ?? entity;
    const value = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
      ? String.fromCodePoint(value) : "\ufffd";
  });
}
export function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const m of tag.matchAll(
    /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
  ))
    result[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return result;
}
export function formFields(html: string, marker: string) {
  const forms = html.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  const form = forms.find((f) =>
    new RegExp(`name=["']?${marker}["'\\s>]`, "i").test(f),
  );
  if (!form)
    throw new Error(
      "This action is not available. The thread may be closed or your account may not have permission.",
    );
  const fields: Record<string, string> = {};
  for (const input of form.match(/<input\b[^>]*>/gi) || []) {
    const a = attributes(input);
    if (a.name && a.type === "hidden") fields[a.name] = a.value || "";
  }
  const a = attributes(form.slice(0, form.indexOf(">") + 1));
  const action = new URL(a.action || "", "https://news.ycombinator.com/");
  if (action.origin !== "https://news.ycombinator.com" || action.username || action.password || a.method?.toLowerCase() !== "post")
    throw new Error("Unexpected Hacker News form.");
  return { fields, action: action.href };
}
function voteTarget(href: string): URL | undefined {
  try {
    const url = new URL(href, "https://news.ycombinator.com/");
    const ids = url.searchParams.getAll("id"),
      actions = url.searchParams.getAll("how"),
      tokens = url.searchParams.getAll("auth");
    const id = Number(ids[0]);
    if (url.origin === "https://news.ycombinator.com" && url.pathname === "/vote" &&
        !url.username && !url.password && !url.hash &&
        ids.length === 1 && Number.isSafeInteger(id) && id > 0 && ids[0] === String(id) &&
        actions.length === 1 && (actions[0] === "up" || actions[0] === "un") &&
        tokens.length === 1 && tokens[0].trim()) return url;
  } catch { /* Ignore unrelated or malformed links in the upstream page. */ }
}

export function voteLink(html: string, id: number, how: "up" | "un") {
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const a = attributes(tag);
    if (!a.href) continue;
    const u = voteTarget(a.href);
    if (
      u &&
      u.searchParams.get("id") === String(id) &&
      u.searchParams.get("how") === how
    )
      return u.href;
  }
  throw new Error(
    how === "up"
      ? "Voting is not available for this item or account."
      : "This item has no active upvote to undo.",
  );
}
const accountActionPaths = {
  favorite: ["/fave", "/unfave"],
  hide: ["/hide", "/unhide"],
  flag: ["/flag", "/unflag"],
  vouch: ["/vouch"],
  downvote: ["/vote"],
} as const;
export type HNItemAction = keyof typeof accountActionPaths;

export function itemActionLinks(html: string, id: number): Partial<Record<HNItemAction, string>> {
  const result: Partial<Record<HNItemAction, string>> = {};
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const href = attributes(tag).href;
    if (!href) continue;
    let url: URL;
    try { url = new URL(href, "https://news.ycombinator.com/"); } catch { continue; }
    if (url.origin !== "https://news.ycombinator.com" || url.username || url.password || url.hash ||
        url.searchParams.getAll("id").length !== 1 || url.searchParams.get("id") !== String(id)) continue;
    for (const action of Object.keys(accountActionPaths) as HNItemAction[]) {
      const paths = accountActionPaths[action];
      if (action === "downvote" ? url.pathname === "/vote" && url.searchParams.get("how") === "down" && url.searchParams.getAll("how").length === 1 && Boolean(url.searchParams.get("auth")?.trim()) && url.searchParams.getAll("auth").length === 1 : (paths as readonly string[]).includes(url.pathname)) {
        result[action] ||= url.href;
      }
    }
  }
  return result;
}

export function favoriteItemIds(html: string): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const href = attributes(tag).href;
    if (!href) continue;
    try {
      const url = new URL(href, "https://news.ycombinator.com/");
      const values = url.searchParams.getAll("id"), id = Number(values[0]);
      if (url.origin === "https://news.ycombinator.com" && url.pathname === "/item" &&
          values.length === 1 && Number.isSafeInteger(id) && id > 0 && values[0] === String(id) && !seen.has(id)) {
        seen.add(id); ids.push(id);
      }
    } catch { /* Ignore unrelated or malformed links. */ }
  }
  return ids;
}

export function scoreFromPage(html: string, id: number) {
  for (const match of html.matchAll(/<span\b([^>]*)>([^<]*)<\/span>/gi)) {
    if (attributes(match[1]).id === `score_${id}`) {
      const score = Number(match[2].match(/^\d+/)?.[0]);
      if (Number.isFinite(score)) return score;
    }
  }
  return undefined;
}
export function voteState(html: string) {
  const result: Record<
    number,
    { liked: boolean; canVote: boolean; score?: number }
  > = {};
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const a = attributes(tag);
    if (!a.href) continue;
    const u = voteTarget(a.href);
    if (!u) continue;
    const id = Number(u.searchParams.get("id")),
      how = u.searchParams.get("how");
    if (Number.isSafeInteger(id) && id > 0 && (how === "up" || how === "un"))
      result[id] = {
        liked: how === "un",
        canVote: true,
        score: scoreFromPage(html, id),
      };
  }
  return result;
}

export function postIdFromLocation(location?: string): number | undefined {
  try {
    const target = new URL(location || "", "https://news.ycombinator.com/");
    const id = Number(target.searchParams.get("id"));
    if (
      target.origin === "https://news.ycombinator.com" &&
      target.pathname === "/item" &&
      Number.isSafeInteger(id) &&
      id > 0
    )
      return id;
  } catch {
    /* Non-item redirects have no discussion destination. */
  }
}
