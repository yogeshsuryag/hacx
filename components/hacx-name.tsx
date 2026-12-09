"use client";
import type { ReactNode } from "react";
import { useIsHacxUser } from "@/lib/hacx-users";

/**
 * The one place that marks hacx users: a tiny orange hacx "X" after the username, like a verified tick.
 * Swap the markup/CSS (.hacx-tick) here without touching call sites.
 */
export function HacxName({ username, children }: { username?: string | null; children?: ReactNode }) {
  const isHacx = useIsHacxUser(username);
  return (
    <>
      {children ?? username}
      {isHacx && (
        <span className="hacx-tick" role="img" aria-label="hacx user" title="hacx user">
          <svg viewBox="0 0 630 531" fill="currentColor" aria-hidden="true" focusable="false">
            <path d="M46 531H192L576 0H431Z" />
            <path d="M54 0H199L583 531H438Z" />
          </svg>
        </span>
      )}
    </>
  );
}
