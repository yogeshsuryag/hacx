import { topics } from "./hn.ts";
import { isLegacyDefaultHomeTabs, parseHomeTabs } from "./home-tabs.ts";
import type { FeedName } from "./navigation.ts";
export type Preferences = {
  theme: "light" | "dark" | "system";
  interests: string[];
  compact: boolean;
  hideRead: boolean;
  notifications: boolean;
  openLinksInHacx: boolean;
};
export const defaultPreferences: Preferences = {
  theme: "system",
  interests: [],
  compact: false,
  hideRead: false,
  notifications: false,
  openLinksInHacx: true,
};
/** Home tab order is device-local; a deep-linked feed is never persisted here. */
export const HOME_TABS_KEY = "hacx-home-tabs";

export function readHomeTabs(): FeedName[] {
  try {
    const raw = localStorage.getItem(HOME_TABS_KEY);
    const stored = raw === null ? null : JSON.parse(raw);
    const tabs = parseHomeTabs(stored);
    // Someone who never customised the strip still has the old two-tab list.
    // Upgrade it once so their next edit starts from the new default.
    if (isLegacyDefaultHomeTabs(stored)) writeHomeTabs(tabs);
    return tabs;
  } catch {
    return parseHomeTabs(null);
  }
}

export function writeHomeTabs(tabs: readonly FeedName[]) {
  try {
    localStorage.setItem(HOME_TABS_KEY, JSON.stringify(parseHomeTabs(tabs)));
  } catch { /* Private mode still allows the current session's tab choices. */ }
}

export function normalizePreferences(input: unknown): Preferences {
  const p =
    input && typeof input === "object"
      ? (input as Record<string, unknown>)
      : {};
  return {
    theme: p.theme === "dark" || p.theme === "light" ? p.theme : "system",
    interests: Array.isArray(p.interests)
      ? [
          ...new Set(
            p.interests.filter(
              (i): i is string => typeof i === "string" && topics.includes(i),
            ),
          ),
        ]
      : [],
    compact: p.compact === true,
    hideRead: p.hideRead === true,
    notifications: p.notifications === true,
    openLinksInHacx: p.openLinksInHacx !== false,
  };
}
