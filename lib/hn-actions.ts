import { itemActionLinks, type HNItemAction } from "./hn-forms.ts";

export type ItemAction = Exclude<HNItemAction, "downvote"> | "downvote";
export type ItemActionState = Partial<Record<HNItemAction, string>>;

export function actionState(html: string, id: number): ItemActionState {
  return itemActionLinks(html, id);
}

export function actionTarget(html: string, id: number, action: HNItemAction, desired?: boolean): string {
  const links = actionState(html, id);
  if (action === "downvote") {
    if (!links.downvote) throw new Error("Downvoting is not available for this item or account.");
    return links.downvote;
  }
  if (action === "vouch") {
    if (!links.vouch) throw new Error("Vouching is not available for this item or account.");
    return links.vouch;
  }
  const path = action === "favorite" ? (desired ? "/fave" : "/unfave")
    : action === "hide" ? (desired ? "/hide" : "/unhide")
      : desired ? "/flag" : "/unflag";
  const link = Object.values(links).find((href) => new URL(href).pathname === path);
  if (!link) throw new Error("This action is not available for this item or account.");
  return link;
}

export function actionConfirmed(html: string, id: number, action: HNItemAction, desired?: boolean): boolean {
  const links = actionState(html, id);
  if (action === "vouch") return !links.vouch;
  if (action === "downvote") return false;
  const opposite = action === "favorite" ? (desired ? "/unfave" : "/fave")
    : action === "hide" ? (desired ? "/unhide" : "/hide")
      : desired ? "/unflag" : "/flag";
  return Object.values(links).some((href) => new URL(href).pathname === opposite);
}
