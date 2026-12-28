"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Avatar } from "@/components/common";
import { utcDayKey, type DailyMatch } from "@/lib/daily-matches";
import type { FindProfile } from "@/lib/find";
import "./daily-matches.css";

export type DailyMatchesProps = {
  owner: string;
  active: boolean;
  onConnect: (profile: FindProfile) => void;
  onProfile: (name: string) => void;
  excluded: readonly string[];
};

const normalizeName = (value: string) => value.trim().replace(/^@/, "").toLowerCase();

export function DailyMatches({ owner, active, onConnect, onProfile, excluded }: DailyMatchesProps) {
  const headingId = useId();
  const [day, setDay] = useState(() => utcDayKey());
  const [result, setResult] = useState<{ owner: string; day: string; matches: DailyMatch[] }>();
  // A block can remove a peer from the inbox. Re-read eligibility before
  // showing recommendations for the new set of contacts.
  const contacts = [...excluded].sort().join(",");
  const key = [owner, day, contacts].join(":");
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setResult(undefined);
  }

  useEffect(() => {
    if (!active || !owner) return;
    let request: AbortController | undefined;
    let refreshed = 0;
    let midnight: number;
    const sync = async () => {
      if (document.hidden) return;
      const now = Date.now();
      if (day !== utcDayKey(now)) {
        setDay(utcDayKey(now));
        return;
      }
      clearTimeout(midnight);
      midnight = window.setTimeout(sync, 86_400_000 - (now % 86_400_000) + 50);
      if (request || now - refreshed < 60_000) return;
      const controller = new AbortController();
      request = controller;
      try {
        const res = await fetch(`/api/find/matches?owner=${encodeURIComponent(owner)}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (res.status === 401 && !controller.signal.aborted) setResult(undefined);
        if (!res.ok) return;
        const data = await res.json() as { matches?: DailyMatch[] };
        if (controller.signal.aborted || !Array.isArray(data.matches)) return;
        refreshed = Date.now();
        setResult({ owner, day, matches: data.matches });
      } catch {
        // Recommendations are optional. Retry when online or back in Find.
      } finally {
        request = undefined;
      }
    };
    void sync();
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      request?.abort();
      clearTimeout(midnight);
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [owner, active, day, contacts]);

  const matches = useMemo(() => {
    if (!owner || !result || result.owner !== owner || result.day !== day) return [];
    const blocked = new Set<string>([normalizeName(owner)]);
    for (const name of excluded) {
      const key = normalizeName(name);
      if (key) blocked.add(key);
    }
    return result.matches.filter(item => {
      const key = normalizeName(item?.profile?.username ?? "");
      return key.length > 0 && !blocked.has(key);
    });
  }, [owner, result, day, excluded]);

  if (!matches.length) return null;

  return (
    <section className="daily-matches" aria-labelledby={headingId}>
      <h2 id={headingId} className="daily-matches-head">Today</h2>
      <ul className="daily-matches-list">
        {matches.map(({ profile, complementary, reason }) => {
          const { username, role, company, headline } = profile;
          return (
            <li key={username}>
              <article
                className="daily-match"
                data-complementary={complementary || undefined}
                aria-label={`@${username}`}
              >
                <Avatar name={username} size={40} onClick={() => onProfile(username)} />
                <div className="daily-match-body">
                  <div className="daily-match-top">
                    <button
                      type="button"
                      className="daily-match-id"
                      aria-label={`View @${username}’s profile`}
                      onClick={() => onProfile(username)}
                    >
                      <span className="daily-match-name">@{username}</span>
                      <span className="daily-match-role">{role}{company ? ` at ${company}` : ""}</span>
                    </button>
                    <button
                      type="button"
                      className="daily-match-connect"
                      aria-label={`Connect with @${username}`}
                      onClick={() => onConnect(profile)}
                    >
                      Connect
                    </button>
                  </div>
                  <p className="daily-match-reason">{reason}</p>
                  <p className="daily-match-headline">{headline}</p>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
