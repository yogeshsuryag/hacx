"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
  const [result, setResult] = useState<{ owner: string; day: string; matches: DailyMatch[] } | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const settled = useRef<{ owner: string; day: string; status: "ok" | "auth" } | null>(null);

  useEffect(() => {
    if (!active || !owner) return;
    const syncDay = () => {
      const current = utcDayKey();
      setDay(prev => (prev === current ? prev : current));
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncDay();
    };
    const onOnline = () => {
      const current = utcDayKey();
      setDay(prev => (prev === current ? prev : current));
      if (settled.current?.owner !== owner || settled.current.day !== current || settled.current.status !== "ok") {
        settled.current = null;
        setRetryTick(v => v + 1);
      }
    };
    syncDay();
    window.addEventListener("focus", syncDay);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", syncDay);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, owner]);

  useEffect(() => {
    if (!active || !owner) return;
    const current = settled.current;
    if (current && current.owner === owner && current.day === day) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/find/matches?owner=${encodeURIComponent(owner)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (res.status === 401) {
          settled.current = { owner, day, status: "auth" };
          setResult(prev => (prev?.owner === owner ? null : prev));
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { matches?: unknown };
        if (controller.signal.aborted) return;
        const matches = Array.isArray(data?.matches) ? (data.matches as DailyMatch[]) : [];
        settled.current = { owner, day, status: "ok" };
        setResult({ owner, day, matches });
      } catch {
        // Silent when offline or unavailable; retries on next activation or online event.
      }
    })();
    return () => controller.abort();
  }, [active, owner, day, retryTick]);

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
