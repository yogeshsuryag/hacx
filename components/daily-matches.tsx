"use client";

import { useId, useMemo } from "react";
import { Avatar } from "@/components/common";
import { getDailyMatches, utcDayKey } from "@/lib/daily-matches";
import type { FindProfile } from "@/lib/find";
import "./daily-matches.css";

export type DailyMatchesProps = {
  mine: FindProfile | null;
  profiles: readonly FindProfile[];
  excluded?: Iterable<string>;
  onConnect: (profile: FindProfile) => void;
  date?: Date | string | number;
};

export function DailyMatches({ mine, profiles, excluded, onConnect, date }: DailyMatchesProps) {
  const headingId = useId();
  const day = date ?? utcDayKey();
  const matches = useMemo(
    () => getDailyMatches(mine, profiles, excluded, day),
    [mine, profiles, excluded, day],
  );
  if (!matches.length) return null;

  return (
    <section className="daily-matches" aria-labelledby={headingId}>
      <h2 id={headingId} className="daily-matches-head">Daily intros</h2>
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
                <Avatar name={username} size={40} />
                <div className="daily-match-body">
                  <div className="daily-match-top">
                    <div className="daily-match-id">
                      <span className="daily-match-name">@{username}</span>
                      <span className="daily-match-role">{role}{company ? ` at ${company}` : ""}</span>
                    </div>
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
