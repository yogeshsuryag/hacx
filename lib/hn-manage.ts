import { attributes, decode } from "./hn-forms.ts";

export type EditableFields = Partial<Record<"title" | "url" | "text", string>>;

const base = "https://news.ycombinator.com";

function hasAttribute(tag: string, name: string) {
  return new RegExp(`\\s${name}(?:\\s|=|/?>)`, "i").test(tag);
}

function parseUrl(value: string, relative = false): URL | undefined {
  try {
    return new URL(value, relative ? `${base}/` : undefined);
  } catch {
    return undefined;
  }
}

function matchingId(url: URL, id: number) {
  const ids = url.searchParams.getAll("id");
  return Number.isSafeInteger(id) && id > 0 && ids.length === 1 && ids[0] === String(id);
}

export function managementLinks(html: string, id: number): { edit?: string; delete?: string } {
  const result: { edit?: string; delete?: string } = {};
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
    const href = attributes(tag).href;
    if (href === undefined) continue;
    const url = parseUrl(href, true);
    if (!url || url.origin !== base || url.username || url.password || !matchingId(url, id)) continue;
    if (url.pathname === "/edit" && !result.edit) result.edit = url.href;
    if (url.pathname === "/delete-confirm" && !result.delete) result.delete = url.href;
  }
  return result;
}

function unavailable(): Error {
  return new Error("This action is not available. The thread may be closed or your account may not have permission.");
}

export function managementForm(html: string, id: number, kind: "edit" | "delete"): { action: string; fields: Record<string, string>; editable: EditableFields } {
  const path = kind === "edit" ? "/xedit" : "/xdelete";
  const forms = html.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  for (const form of forms) {
    const openEnd = form.indexOf(">");
    if (openEnd < 0) continue;
    const formTag = form.slice(0, openEnd + 1);
    const formAttrs = attributes(formTag);
    const action = parseUrl(formAttrs.action || "", true);
    if (!action || action.origin !== base || action.pathname !== path || action.username || action.password || action.search || action.hash || formAttrs.method?.toLowerCase() !== "post") continue;

    const fields: Record<string, string> = {};
    const editable: EditableFields = {};
    const seen = new Set<string>();
    let valid = true;
    const controls = form.match(/<input\b[^>]*>|<textarea\b[\s\S]*?<\/textarea\s*>|<button\b[\s\S]*?<\/button\s*>/gi) || [];
    let affirmative = false;
    for (const control of controls) {
      const tagName = /^<(\w+)/.exec(control)?.[1].toLowerCase();
      const openTag = tagName === "textarea" || tagName === "button" ? control.slice(0, control.indexOf(">") + 1) : control;
      const a = attributes(openTag);
      const name = a.name;
      const type = (a.type || (tagName === "button" ? "submit" : tagName === "textarea" ? "textarea" : "text")).toLowerCase();
      if (type === "submit") {
        const value = a.value || (tagName === "button" ? decode(control.slice(control.indexOf(">") + 1, control.toLowerCase().lastIndexOf("</button"))).replace(/<[^>]*>/g, "").trim() : "");
        if (kind === "delete" && /^(yes|delete)$/i.test(value.trim()) && !hasAttribute(openTag, "disabled")) {
          if (affirmative || (name && seen.has(name))) { valid = false; break; }
          affirmative = true;
          if (name) { fields[name] = value; seen.add(name); }
        }
        continue;
      }
      if (!name) continue;
      if (seen.has(name)) { valid = false; break; }
      seen.add(name);
      if (type === "hidden") {
        if (hasAttribute(openTag, "disabled")) { valid = false; break; }
        fields[name] = a.value || "";
        continue;
      }
      if (kind === "edit" && ["title", "url", "text"].includes(name)) {
        if (hasAttribute(openTag, "disabled") || hasAttribute(openTag, "readonly") || (name === "text" ? tagName !== "textarea" : tagName !== "input" || !["text", "url"].includes(type))) { valid = false; break; }
        const value = tagName === "textarea" ? decode(control.slice(control.indexOf(">") + 1, control.toLowerCase().lastIndexOf("</textarea"))) : a.value || "";
        if (name === "title") editable.title = value;
        else if (name === "url") editable.url = value;
        else editable.text = value;
        continue;
      }

    }
    if (!valid || fields.id !== String(id) || !fields.hmac) continue;
    if (kind === "edit" ? Object.keys(editable).length === 0 : !affirmative) continue;
    return { action: action.href, fields, editable };
  }
  throw unavailable();
}
