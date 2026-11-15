import type { View } from "./client.ts";

export function screenKey(view: View): string {
  if (view.screen === "post" || view.screen === "reader") return `${view.screen}:${view.id}`;
  if (view.screen === "profile") return `profile:${view.name || ""}`;
  return ["home", "explore", "bookmarks", "notifications", "settings"].includes(view.screen)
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

export function captureScroll(root: HTMLElement | null): ScrollPosition {
  const rows = root?.querySelectorAll<HTMLElement>(
    "[data-screen]:not([hidden]) [data-item-id]",
  );
  const header = Array.from(
    root?.querySelectorAll<HTMLElement>("[data-screen]:not([hidden]) .page-header") || [],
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
    "[data-screen]:not([hidden]) [data-item-id]",
  );
  const row = Array.from(rows || []).find(
    (element) => element.dataset.itemId === position.item && element.getClientRects().length > 0,
  );
  if (row) window.scrollBy(0, row.getBoundingClientRect().top - (position.offset || 0));
}
