import type { View } from "./client.ts";

export function screenKey(view: View): string {
  if (view.screen === "post" || view.screen === "reader") return `${view.screen}:${view.id}`;
  if (view.screen === "profile") return `profile:${view.name || ""}`;
  return ["home", "explore", "find", "bookmarks", "notifications", "settings"].includes(view.screen)
    ? view.screen
    : "about";
}

export function retainScreens(previous: View[], current: View): View[] {
  const next = [
    ...previous.filter((view) => screenKey(view) !== screenKey(current)),
    current,
  ];
  const details = next.filter(
    (view) => view.screen === "post" || view.screen === "reader" || view.screen === "profile",
  );
  const evicted = new Set(details.slice(0, -4).map(screenKey));
  return next.filter((view) => !evicted.has(screenKey(view)));
}


export type ScrollPosition = { top: number; item?: string; offset?: number };

export type DiscussionUIState = { collapsed: number[]; requested: number[] };
const discussionUI = new Map<number, DiscussionUIState>();
export function getDiscussionUI(id: number): DiscussionUIState {
  const state = discussionUI.get(id) || { collapsed: [], requested: [] };
  discussionUI.delete(id);
  discussionUI.set(id, state);
  return state;
}
export function setDiscussionUI(id: number, state: DiscussionUIState) {
  discussionUI.delete(id);
  discussionUI.set(id, { collapsed: [...new Set(state.collapsed)].slice(-500), requested: [...new Set(state.requested)].slice(-500) });
  while (discussionUI.size > 8) discussionUI.delete(discussionUI.keys().next().value!);
}
export function setCommentCollapsed(postId: number, commentId: number, collapsed: boolean) {
  const state = getDiscussionUI(postId), ids = new Set(state.collapsed);
  collapsed ? ids.add(commentId) : ids.delete(commentId);
  setDiscussionUI(postId, { ...state, collapsed: [...ids] });
}

export function captureScroll(root: HTMLElement | null): ScrollPosition {
  const rows = root?.querySelectorAll<HTMLElement>(
    "[data-screen][data-active='true'] [data-item-id]",
  );
  const header = Array.from(
    root?.querySelectorAll<HTMLElement>("[data-screen][data-active='true'] .page-header") || [],
  ).find((element) => element.getClientRects().length > 0);
  const inset = header?.getBoundingClientRect().bottom || 0;
  const row = Array.from(rows || []).find((element) => {
    const box = element.getBoundingClientRect();
    return box.bottom > inset && box.top < window.innerHeight;
  });
  return {
    top: window.scrollY,
    item: row?.dataset.itemId,
    offset: row?.getBoundingClientRect().top,
  };
}

export function restoreScroll(root: HTMLElement | null, position?: ScrollPosition) {
  window.scrollTo({ top: position?.top || 0 });
  if (!position?.item) return;
  const rows = root?.querySelectorAll<HTMLElement>(
    "[data-screen][data-active='true'] [data-item-id]",
  );
  const row = Array.from(rows || []).find(
    (element) => element.dataset.itemId === position.item && element.getClientRects().length > 0,
  );
  if (!row) return;
  // If layout is still settling (a hidden Home becoming active), the row's
  // rect can be wildly off; keep the saved window offset instead of jumping.
  const delta = row.getBoundingClientRect().top - (position.offset || 0);
  if (Math.abs(delta) < 120) window.scrollBy(0, delta);
}
