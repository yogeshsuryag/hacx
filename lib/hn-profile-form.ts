/** Parse and rebuild Hacker News' own-profile form (/user?id=me → POST /xuser) so only `about` changes. */
export type FormField = [name: string, value: string];

export const decodeEntities = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
    if (m[1] !== tag.slice(1).split(/\s/)[0]) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** Returns every submitted field of the xuser form in order, with its current value. */
export function parseXuserForm(html: string): { fields: FormField[]; about: string } {
  const form = html.match(/<form\b[^>]*action=["']?\/?xuser["']?[^>]*>([\s\S]*?)<\/form>/i)?.[1];
  if (!form) throw new Error("Could not read your Hacker News profile form.");
  const fields: FormField[] = [];
  const re = /<input\b[^>]*>|<textarea\b[^>]*>[\s\S]*?<\/textarea>|<select\b[^>]*>[\s\S]*?<\/select>/gi;
  for (const m of form.matchAll(re)) {
    const raw = m[0], tag = raw.slice(1, raw.search(/[\s>]/)).toLowerCase();
    const a = attrs(raw.slice(0, raw.indexOf(">") + 1));
    if (!a.name) continue;
    if (tag === "input") {
      const type = (a.type || "text").toLowerCase();
      if (["submit", "button", "image", "reset", "file"].includes(type)) continue;
      if ((type === "checkbox" || type === "radio") && !("checked" in a)) continue;
      fields.push([a.name, a.value ?? ""]);
    } else if (tag === "textarea") {
      fields.push([a.name, decodeEntities(raw.replace(/^<textarea\b[^>]*>/i, "").replace(/<\/textarea>$/i, "")).replace(/\r\n/g, "\n")]);
    } else {
      const options = [...raw.matchAll(/<option\b([^>]*)>([\s\S]*?)(?=<\/option>|<option\b|<\/select>)/gi)].map((o) => {
        const oa = attrs(`<option ${o[1]}>`);
        return { value: oa.value ?? decodeEntities(o[2].trim()), selected: "selected" in oa };
      });
      const chosen = options.find((o) => o.selected) ?? options[0];
      if (chosen) fields.push([a.name, chosen.value]);
    }
  }
  const about = fields.find(([n]) => n === "about");
  if (!about || !fields.some(([n]) => n === "hmac") || !fields.some(([n]) => n === "id"))
    throw new Error("Hacker News changed its profile form, so your bio could not be saved.");
  return { fields, about: about[1] };
}

/** Same fields and values as HN gave us, with only `about` replaced. */
export function buildXuserBody(fields: FormField[], about: string): URLSearchParams {
  const body = new URLSearchParams();
  for (const [name, value] of fields) body.append(name, name === "about" ? about.replace(/\r?\n/g, "\r\n") : value);
  return body;
}

/**
 * Result of POST /xuser with redirects left unfollowed.
 * A save comes back to your own user page. A login redirect is an expired session.
 */
export function profileWriteResult(status: number, location: string | null, body: string, username: string): "ok" | "session" | "rejected" {
  if (status < 200 || status >= 400) return "rejected";
  let dest: URL | null = null;
  if (location) {
    try { dest = new URL(location, "https://news.ycombinator.com/"); } catch { return "rejected"; }
    if (dest.origin !== "https://news.ycombinator.com" || dest.username || dest.password) return "rejected";
    if (dest.pathname === "/login") return "session";
  }
  if (status >= 300) {
    return dest?.pathname === "/user" && dest.searchParams.get("id") === username ? "ok" : "rejected";
  }
  return body.includes("logout?") ? "ok" : "session";
}

export const ABOUT_MAX = 5000;
export function cleanAbout(value: unknown): string {
  if (typeof value !== "string") throw new Error("Bio must be text.");
  const text = value.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (text.length > ABOUT_MAX) throw new Error(`Bio must be ${ABOUT_MAX} characters or fewer.`);
  return text;
}

/** Local preview of how HN renders `about`: escaped text, blank-line paragraphs, bare URLs linked. */
export function aboutToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text.split(/\n{2,}/).filter(Boolean).map((para) =>
    esc(para).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" rel="nofollow">${u}</a>`).replace(/\n/g, "<br>")
  ).map((p) => `<p>${p}</p>`).join("");
}
