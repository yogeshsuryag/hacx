import { topics } from "./hn.ts";
export type Preferences = {
  theme: "light" | "dark" | "system";
  interests: string[];
  compact: boolean;
  hideRead: boolean;
  notifications: boolean;
};
export const defaultPreferences: Preferences = {
  theme: "system",
  interests: [],
  compact: false,
  hideRead: false,
  notifications: false,
};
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
  };
}
