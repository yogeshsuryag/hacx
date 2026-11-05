export function decode(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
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
  if (action.origin !== "https://news.ycombinator.com")
    throw new Error("Unexpected Hacker News form.");
  return { fields, action: action.href };
}
export function voteLink(html: string, id: number, how: "up" | "un") {
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const a = attributes(tag);
    if (!a.href) continue;
    const u = new URL(a.href, "https://news.ycombinator.com/");
    if (
      u.origin === "https://news.ycombinator.com" &&
      u.pathname === "/vote" &&
      u.searchParams.get("id") === String(id) &&
      u.searchParams.get("how") === how &&
      u.searchParams.has("auth")
    )
      return u.href;
  }
  throw new Error(
    how === "up"
      ? "Voting is not available for this item or account."
      : "This item has no active upvote to undo.",
  );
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
    const u = new URL(a.href, "https://news.ycombinator.com/");
    if (
      u.origin !== "https://news.ycombinator.com" ||
      u.pathname !== "/vote" ||
      !u.searchParams.has("auth")
    )
      continue;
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
