import { formFields, postIdFromLocation } from "./hn-forms.ts";
import { managementForm } from "./hn-manage.ts";
import { normalizePublication, publicationMatches, sameArticle } from "./publication-match.ts";
import type { PublicationDependencies, PublicationInput, PublicationReceipt, PublicationResult } from "./publication-types.ts";

export class PublicationError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export function publicationKey(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))
    throw new PublicationError("Reload the composer before posting.");
  return value.toLowerCase();
}
function destination(value: string | null): string | null {
  if (!value) return null;
  try {
    const id = postIdFromLocation(value);
    if (!id) return null;
    const url = new URL(value, "https://news.ycombinator.com/");
    const fragment = /^#\d+$/.test(url.hash) ? url.hash : "";
    return `https://news.ycombinator.com/item?id=${id}${fragment}`;
  } catch { return null; }
}
function result(receipt: PublicationReceipt): PublicationResult | undefined {
  if (receipt.status === "not_sent") return { status: "not_sent", error: receipt.error || "No post was sent. You can try again." };
  if ((receipt.status === "confirmed" || receipt.status === "existing") && receipt.item)
    return { status: receipt.status, location: `https://news.ycombinator.com/item?id=${receipt.item}` };
}
async function confirm(owner: string, input: PublicationInput, receipt: PublicationReceipt, deps: PublicationDependencies): Promise<PublicationResult> {
  const terminal = result(receipt);
  if (terminal) {
    if (receipt.item) {
      try { const item = await deps.item(receipt.item); return { ...terminal, dead: Boolean(item?.dead), deleted: Boolean(item?.deleted) }; } catch {}
    }
    return terminal;
  }
  if (!receipt.sent) return { status: "pending", error: "Hacx is still checking this attempt. Your draft is saved." };
  try {
    const direct = postIdFromLocation(receipt.destination || undefined);
    if (direct && input.action === "submit" && input.url) {
      const item = await deps.item(direct);
      if (item?.type === "story" && !item.deleted && item.url && sameArticle(input.url, item.url) &&
          (item.by !== owner || item.id <= receipt.baseline || item.time < receipt.created / 1000 - 15)) {
        await deps.store.update(receipt.key, owner, { status: "existing", item: item.id });
        return { status: "existing", location: `https://news.ycombinator.com/item?id=${item.id}`, dead: Boolean(item.dead) };
      }
    }
    const submitted = (await deps.submitted(owner)).filter(id => Number.isSafeInteger(id) && id > receipt.baseline);
    const since = Math.floor(receipt.created / 1000) - 15;
    const through = Math.floor(receipt.sent / 1000) + 660;
    const indexed = submitted.length > 48 ? await deps.candidates(owner, since, through, input) : submitted;
    const hash = receipt.destination ? Number(new URL(receipt.destination).hash.slice(1)) : 0;
    const ids = [...new Set([direct || 0, hash, ...indexed])]
      .filter(id => Number.isSafeInteger(id) && id > receipt.baseline);
    for (const id of ids) {
      const item = await deps.item(id);
      if (!item || item.deleted || item.by !== owner || item.time < since || item.time > through ||
          (input.action === "reply" ? item.type !== "comment" || item.parent !== input.id : item.type !== "story")) continue;
      let matches = publicationMatches(input, item);
      if (!matches && !(input.action === "submit" && input.url)) {
        const response = await deps.page(`/edit?id=${id}`);
        if (response.status !== 200) { await response.body?.cancel().catch(() => {}); continue; }
        const html = await response.text();
        if (!html.includes("logout?")) continue;
        try { matches = publicationMatches(input, item, managementForm(html, id, "edit").editable); }
        catch { continue; }
      }
      if (!matches) continue;
      await deps.store.update(receipt.key, owner, { status: "confirmed", item: id });
      return { status: "confirmed", location: `https://news.ycombinator.com/item?id=${id}`, dead: Boolean(item.dead) };
    }
  } catch { /* Confirmation can be retried without repeating the mutation. */ }
  return { status: "pending", error: "Publication is not confirmed yet. Your draft is saved; check again before posting a new attempt." };
}

function hnRejectionMessage(html: string): string {
  if (html && !html.includes("logout?")) {
    return "Your HN session expired. Sign in again before posting.";
  }
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const known = body.match(/(Unknown or expired link\.?|Sorry, you(?:'|&#x27;)re submitting too fast\.?|Please try again\.?|Titles cannot be longer than 80 characters\.?|That(?:'|&#x27;)s an invalid URL\.?|We(?:'|&#x27;)re sorry,[^.]*\.|Please provide [^.]*\.|You must [^.]*\.)/i);
  if (known) return known[1].replace(/&#x27;/g, "'");
  return "Hacker News did not accept this post. Check your title, link, and account status.";
}

export async function publish(owner: string, keyValue: unknown, value: unknown, check: boolean, deps: PublicationDependencies): Promise<PublicationResult> {
  const key = publicationKey(keyValue), input = normalizePublication(value);
  const now = deps.now || Date.now;
  const fingerprint = await deps.fingerprint(JSON.stringify(input));
  const seed: PublicationReceipt = { key, username: owner, fingerprint,
    status: check ? "not_sent" : "preparing", baseline: 0, created: now(), sent: null,
    item: null, destination: null, error: check ? "This attempt was not sent. You can try again." : null };
  // A status check reserves a missing ID as not-sent, fencing off a late initial request.
  const claim = await deps.store.claim(seed);
  const receipt = claim.receipt;
  if (receipt.username !== owner) throw new PublicationError("This attempt belongs to another account.", 401);
  if (receipt.fingerprint !== fingerprint) throw new PublicationError("This attempt has different content. Reopen its saved draft.", 409);
  if (!claim.created || check) return confirm(owner, input, receipt, deps);
  let form: ReturnType<typeof formFields>;
  try {
    const before = await deps.submitted(owner);
    receipt.baseline = before.reduce((highest, id) => Number.isSafeInteger(id) ? Math.max(highest, id) : highest, 0);
    const response = await deps.page(input.action === "reply" ? `/reply?id=${input.id}` : "/submit");
    if (response.status >= 300 && response.status < 400 && /\/login\b/i.test(response.headers.get("location") || "")) {
      await response.body?.cancel().catch(() => {});
      throw new Error("Your HN session expired. Sign in again before posting.");
    }
    if (response.status !== 200) { await response.body?.cancel().catch(() => {}); throw new Error("HN could not open the composer. Try again later."); }
    const html = await response.text();
    if (!html.includes("logout?")) throw new Error("Your HN session expired. Sign in again before posting.");
    form = formFields(html, input.action === "reply" ? "parent" : "fnid");
    if (input.action === "reply" && (form.fields.parent !== String(input.id) || !form.fields.hmac))
      throw new Error("HN could not authorize a reply to this exact post.");
    if (input.action === "submit" && !form.fields.fnid) throw new Error("HN could not authorize this submission.");
    const action = new URL(form.action);
    if (action.origin !== "https://news.ycombinator.com" || action.username || action.password ||
        (input.action === "reply" ? action.pathname !== "/comment" : !["/r", "/xsubmit"].includes(action.pathname)))
      throw new Error("HN returned an unexpected publishing form.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "This attempt was not sent. Try again.";
    await deps.store.update(key, owner, { status: "not_sent", error: message });
    return { status: "not_sent", error: message };
  }
  const fields = new URLSearchParams(form.fields);
  if (input.action === "reply") fields.set("text", input.text);
  else { fields.set("title", input.title); fields.set("url", input.url); fields.set("text", input.text); }
  receipt.sent = now(); receipt.status = "sending";
  await deps.store.update(key, owner, { status: "sending", baseline: receipt.baseline, sent: receipt.sent });
  let postStatus = 0;
  let postHtml = "";
  try {
    const response = await deps.page(form.action, fields);
    postStatus = response.status;
    receipt.destination = postStatus >= 300 && postStatus < 400 ? destination(response.headers.get("location")) : null;
    if (postStatus === 200) postHtml = await response.text().catch(() => "");
    else await response.body?.cancel().catch(() => {});
  } catch { /* The request may have reached HN. Never send it again. */ }
  await deps.store.update(key, owner, { status: "pending", destination: receipt.destination });
  let verified = await confirm(owner, input, receipt, deps);
  if (verified.status === "pending" && postStatus >= 300 && postStatus < 400 && deps.confirmDelays?.length) {
    for (const delay of deps.confirmDelays) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      verified = await confirm(owner, input, receipt, deps);
      if (verified.status !== "pending") break;
    }
  }
  if (verified.status === "pending" && postStatus === 200) {
    const message = hnRejectionMessage(postHtml);
    await deps.store.update(key, owner, { status: "not_sent", error: message });
    return { status: "not_sent", error: message };
  }
  return verified;
}
