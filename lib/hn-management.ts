import type { Item } from "./hn.ts";
import { managementLinks, managementForm, type EditableFields } from "./hn-manage.ts";

type Dependencies = {
  item: (id: number) => Promise<Item | null>;
  page: (url: string, fields?: URLSearchParams) => Promise<Response>;
};
export class ManagementError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
async function page(url: string, deps: Dependencies) {
  const response = await deps.page(url);
  if (response.status !== 200) throw new ManagementError("Hacker News could not load this action.", 503);
  const html = await response.text();
  if (!html.includes("logout?"))
    throw new ManagementError("Your Hacker News session expired. Please sign in again.", 401);
  return html;
}
async function owned(owner: string, id: number, deps: Dependencies) {
  const item = await deps.item(id);
  if (!item || item.deleted) throw new ManagementError("This post is no longer available.", 404);
  if (item.by !== owner) throw new ManagementError("You can only change your own Hacker News posts.", 403);
  const html = await page(`/item?id=${id}`, deps);
  return { item, links: managementLinks(html, id) };
}
export async function managementState(owner: string, id: number, edit: boolean, deps: Dependencies) {
  const { links } = await owned(owner, id, deps);
  if (edit && !links.edit) throw new ManagementError("Hacker News no longer allows editing this post.", 403);
  const editable = edit ? managementForm(await page(links.edit!, deps), id, "edit").editable : undefined;
  return { canEdit: Boolean(links.edit), canDelete: Boolean(links.delete), editable };
}
export type ManagementCommand<Fields = EditableFields> = {
  action: "edit" | "delete";
  fields?: Fields;
  original?: Fields;
  confirmed?: boolean;
};
function equal(first: string, second: string) {
  return first.replace(/\r\n?/g, "\n").trim() === second.replace(/\r\n?/g, "\n").trim();
}
function editFields(value: unknown): EditableFields {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ManagementError("Reload the editor before saving.");
  const fields: EditableFields = {};
  for (const [name, field] of Object.entries(value)) {
    if (!["title", "url", "text"].includes(name) || typeof field !== "string" || field.includes("\0"))
      throw new ManagementError("Invalid edit fields.");
    if (name === "title" && (!field.trim() || field.length > 80))
      throw new ManagementError("Use a title of up to 80 characters.");
    if (name === "text" && field.length > 10000)
      throw new ManagementError("Use at most 10,000 characters.");
    if (name === "url" && field) {
      let url;
      try { url = new URL(field); } catch { throw new ManagementError("Enter a valid article URL."); }
      if (field.length > 2048 || !["http:", "https:"].includes(url.protocol))
        throw new ManagementError("Use an http or https article URL.");
    }
    fields[name as keyof EditableFields] = field;
  }
  if (!Object.keys(fields).length) throw new ManagementError("No changes to save.");
  return fields;
}
export async function updateOwnItem(owner: string, id: number, command: ManagementCommand<unknown>, deps: Dependencies): Promise<Item> {
  if (command.action === "delete" && command.confirmed !== true)
    throw new ManagementError("Confirm deletion before continuing.");
  const fields = command.action === "edit" ? editFields(command.fields) : undefined;
  const original = command.action === "edit" ? editFields(command.original) : undefined;
  const { item, links } = await owned(owner, id, deps);
  if (fields && item.type === "comment" && !fields.text?.trim())
    throw new ManagementError("Write a reply, or choose Delete to remove it.");
  const link = links[command.action];
  if (!link) throw new ManagementError(`Hacker News no longer allows ${command.action === "edit" ? "editing" : "deleting"} this post.`, 403);
  const form = managementForm(await page(link, deps), id, command.action);
  const body = new URLSearchParams(form.fields);
  if (fields && original) {
    const names = Object.keys(form.editable) as (keyof EditableFields)[];
    if (Object.keys(fields).length !== names.length || Object.keys(original).length !== names.length ||
        names.some(name => fields[name] === undefined || original[name] === undefined))
      throw new ManagementError("The Hacker News editor changed. Reopen it before saving.", 409);
    const alreadySaved = names.every(name => equal(form.editable[name]!, fields[name]!));
    if (!alreadySaved && names.some(name => !equal(form.editable[name]!, original[name]!)))
      throw new ManagementError("This post changed elsewhere. Your draft is saved; reopen the editor to review the latest version.", 409);
    if (alreadySaved) return (await deps.item(id)) || item;
    for (const name of names) body.set(name, fields[name]!);
  }
  try {
    // A mutation is sent once. An ambiguous response must never trigger a retry.
    const response = await deps.page(form.action, body);
    await response.body?.cancel().catch(() => {});
    if (response.status < 200 || response.status >= 400) throw new Error("Unconfirmed action.");
    if (response.status >= 300) {
      const destination = new URL(response.headers.get("location") || "", "https://news.ycombinator.com/");
      if (!response.headers.get("location") || destination.origin !== "https://news.ycombinator.com" ||
          !["/item", "/news", "/newest", "/threads"].includes(destination.pathname))
        throw new Error("Unexpected action destination.");
    }
    if (fields) {
      const current = managementForm(await page(link, deps), id, "edit").editable;
      if (Object.entries(fields).some(([name, value]) => current[name as keyof EditableFields] === undefined ||
          !equal(current[name as keyof EditableFields]!, value))) throw new Error("Edit not confirmed.");
    }
    const current = await deps.item(id);
    if (!current || (command.action === "delete" ? !current.deleted : current.deleted || current.by !== owner))
      throw new Error("Item state not confirmed.");
    return current.deleted ? { id, type: item.type, time: item.time, parent: current.parent ?? item.parent, kids: current.kids || item.kids, deleted: true } : current;
  } catch {
    throw new ManagementError(
      `Hacker News has not confirmed this ${command.action === "edit" ? "edit" : "deletion"}. ${command.action === "edit" ? "Your draft is saved. " : ""}Check HN before trying again.`, 409,
    );
  }
}
