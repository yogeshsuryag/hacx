export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const element = target as Element;
  if (typeof element.closest === "function") return !!element.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='textbox']");
  return ["INPUT", "TEXTAREA", "SELECT"].includes((element as HTMLElement).tagName) || (element as HTMLElement).isContentEditable === true;
}
export function hasShortcutModifier(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey">): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}
export function shortcutTargetSelector(action: string): string | null {
  const selectors: Record<string, string> = {
    l: '[data-kbd="vote"]', r: '[data-kbd="reply"]',
    m: '[aria-label*="Bookmark"]', s: '[aria-label*="Share"]',
    Enter: ".story-title", o: ".story-title",
  };
  return selectors[action] || null;
}
export function resolveKey(key: string, pending: string | null, now: number, expiresAt: number): { action: string | null; pending: string | null; expiresAt: number } {
  if (pending && now < expiresAt) {
    const routes: Record<string,string> = { h:"home", e:"explore", n:"notifications", p:"profile", b:"bookmarks" };
    return { action: pending === "g" ? routes[key] || null : null, pending: null, expiresAt: 0 };
  }
  if (key === "g") return { action: null, pending: "g", expiresAt: now + 900 };
  return { action: key, pending: null, expiresAt: 0 };
}
