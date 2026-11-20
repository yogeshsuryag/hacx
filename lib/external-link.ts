export type ClickLike = {
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
};

/**
 * Plain taps open links in Hacx on phones and installed PWAs. Desktop pointer
 * clicks, modified clicks and middle clicks keep native browser behaviour.
 * `href` and `target="_blank"` stay on the anchor for those cases and for no-JS.
 */
export function inAppBrowserContext(context: {
  width: number;
  matches: (query: string) => boolean;
  standalone?: boolean;
} = typeof window === "undefined" ? { width: 0, matches: () => false } : {
  width: window.innerWidth,
  matches: (query: string) => window.matchMedia(query).matches,
  standalone: document.documentElement.dataset.standalone === "true" || (navigator as Navigator & { standalone?: boolean }).standalone === true,
}): boolean {
  const installed = context.standalone || context.matches("(display-mode: standalone)") || context.matches("(display-mode: fullscreen)") || context.matches("(display-mode: minimal-ui)");
  return installed || context.width <= 600;
}

export function shouldOpenInApp(
  event: ClickLike,
  enabled = true,
  context: () => boolean = inAppBrowserContext,
): boolean {
  if (!enabled) return false;
  if (event.button !== undefined && event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  return context();
}
