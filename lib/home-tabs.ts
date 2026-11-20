import { homeFeeds, type FeedName } from "./navigation.ts";

/** The three tabs shown on a fresh install. For you is never removed. */
export const DEFAULT_HOME_TABS: FeedName[] = ["foryou", "new", "top"];
/** The old two-tab default. A stored list equal to it migrates to DEFAULT_HOME_TABS. */
const LEGACY_DEFAULT_HOME_TABS: readonly FeedName[] = ["foryou", "new"];
export const MAX_HOME_TABS = 6;

export const HOME_TAB_LABELS: Record<FeedName, string> = {
  foryou: "For you",
  new: "Latest",
  following: "Following",
  top: "Top",
  best: "Best",
  ask: "Ask",
  show: "Show",
  job: "Jobs",
};

/** Feeds a person may add from the customize sheet, in sheet order. */
export const OPTIONAL_HOME_TABS: FeedName[] = [
  "ask",
  "show",
  "job",
  "best",
  "following",
  "top",
];

export function isHomeTab(value: unknown): value is FeedName {
  return homeFeeds.some((feed) => feed === value);
}

export function labelForHomeTab(tab: string): string {
  return isHomeTab(tab) ? HOME_TAB_LABELS[tab] : tab;
}

/**
 * True when a persisted value is exactly the old two-tab default. Only that
 * value migrates; any other stored list is a person's customisation and stays.
 */
export function isLegacyDefaultHomeTabs(input: unknown): input is FeedName[] {
  return (
    Array.isArray(input) &&
    input.length === LEGACY_DEFAULT_HOME_TABS.length &&
    LEGACY_DEFAULT_HOME_TABS.every((tab, index) => input[index] === tab)
  );
}

/**
 * Validate a persisted tab list. The old default is upgraded to the three-tab
 * default; unknown ids and duplicates are dropped, For you is always first,
 * and the strip never grows past MAX_HOME_TABS. A missing or non-array value
 * falls back to the three default tabs.
 */
export function parseHomeTabs(input: unknown): FeedName[] {
  if (isLegacyDefaultHomeTabs(input)) return [...DEFAULT_HOME_TABS];
  if (!Array.isArray(input)) return [...DEFAULT_HOME_TABS];
  const tabs: FeedName[] = ["foryou"];
  for (const value of input) {
    if (!isHomeTab(value) || tabs.includes(value)) continue;
    if (tabs.length >= MAX_HOME_TABS) break;
    tabs.push(value);
  }
  return tabs;
}

/** Toggle one feed without ever removing For you or exceeding the cap. */
export function toggleHomeTab(tabs: readonly FeedName[], id: FeedName): FeedName[] {
  if (id === "foryou" || !isHomeTab(id)) return [...tabs];
  if (tabs.includes(id)) return tabs.filter((tab) => tab !== id);
  if (tabs.length >= MAX_HOME_TABS) return [...tabs];
  return [...tabs, id];
}
