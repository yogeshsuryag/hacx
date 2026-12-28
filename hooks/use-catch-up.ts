"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CATCH_UP_COMMIT_DELAY_MS,
  CATCH_UP_HEARTBEAT_SEC,
  buildDismissRecord,
  catchUpStorageKey,
  isDismissedByRecord,
  readCatchUpRecord,
  resolveCatchUpVisit,
  toUnixSeconds,
  writeCatchUpRecord,
  type CatchUpSession,
  type CatchUpStorage,
} from "@/lib/catch-up";
import type { Item } from "@/lib/hn";

type CatchUpViewState = {
  ownerKey: string;
  since: number | null;
  dismissed: boolean;
};

const isPageHidden = () => typeof document !== "undefined" && (document.hidden || document.visibilityState === "hidden");

function safeLocalStorage(): CatchUpStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function useCatchUp({ items, active, owner }: { items: readonly Item[]; active: boolean; owner?: string }) {
  const ownerKey = catchUpStorageKey(owner);
  const hasItems = items.length > 0;
  const [state, setState] = useState<CatchUpViewState>({ ownerKey, since: null, dismissed: false });
  const sessionRef = useRef<CatchUpSession | null>(null);
  const itemsRef = useRef<readonly Item[]>(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (!active) return;

    const storage = safeLocalStorage();
    let commitTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    let cancelled = false;

    const applyState = (next: CatchUpSession) => {
      if (cancelled) return;
      setState((prev) => {
        if (prev.ownerKey === next.ownerKey && prev.since === next.since && prev.dismissed === next.dismissed) {
          return prev;
        }
        return { ownerKey: next.ownerKey, since: next.since, dismissed: next.dismissed };
      });
    };

    const stopCommit = () => {
      if (commitTimer !== undefined) {
        window.clearTimeout(commitTimer);
        commitTimer = undefined;
      }
    };

    const stopHeartbeat = () => {
      if (heartbeatTimer !== undefined) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = undefined;
      }
    };

    const writeVisit = (nowSec: number) => {
      const current = readCatchUpRecord(storage, ownerKey);
      const next = {
        v: 1 as const,
        lastVisit: Math.max(current?.lastVisit ?? 0, nowSec),
        dismissedUntil: current?.dismissedUntil ?? 0,
      };
      writeCatchUpRecord(storage, ownerKey, next);
      return current;
    };

    const commitVisit = () => {
      stopCommit();
      if (cancelled || isPageHidden()) return;
      const session = sessionRef.current;
      if (!session || session.ownerKey !== ownerKey || session.committed || session.dismissed) return;
      const nowSec = toUnixSeconds(Date.now());
      const latest = readCatchUpRecord(storage, ownerKey);
      if (isDismissedByRecord(session, latest)) {
        const next: CatchUpSession = { ...session, since: null, dismissed: true, lastActive: Math.max(session.lastActive, nowSec), committed: true };
        sessionRef.current = next;
        applyState(next);
        return;
      }
      writeVisit(nowSec);
      sessionRef.current = { ...session, lastActive: Math.max(session.lastActive, nowSec), committed: true };
    };

    const scheduleCommit = () => {
      stopCommit();
      const session = sessionRef.current;
      if (cancelled || isPageHidden() || !hasItems || !session || session.ownerKey !== ownerKey || session.since === null || session.committed || session.dismissed) {
        return;
      }
      commitTimer = window.setTimeout(commitVisit, CATCH_UP_COMMIT_DELAY_MS);
    };

    const heartbeat = (allowHidden = false) => {
      if (cancelled || (!allowHidden && isPageHidden())) return;
      const session = sessionRef.current;
      if (!session || session.ownerKey !== ownerKey || !session.committed) return;
      const nowSec = toUnixSeconds(Date.now());
      const latest = readCatchUpRecord(storage, ownerKey);
      if (nowSec - (latest?.lastVisit ?? 0) >= CATCH_UP_HEARTBEAT_SEC) {
        writeVisit(nowSec);
      }
      sessionRef.current = { ...session, lastActive: Math.max(session.lastActive, nowSec) };
    };

    const startHeartbeat = () => {
      stopHeartbeat();
      if (!isPageHidden()) {
        heartbeatTimer = window.setInterval(heartbeat, CATCH_UP_HEARTBEAT_SEC * 1000);
      }
    };

    const syncVisit = () => {
      if (cancelled || isPageHidden()) return;
      const nowSec = toUnixSeconds(Date.now());
      const record = readCatchUpRecord(storage, ownerKey);
      const { session, seedRecord } = resolveCatchUpVisit({
        ownerKey,
        record,
        nowSec,
        previous: sessionRef.current,
      });
      if (seedRecord) writeCatchUpRecord(storage, ownerKey, seedRecord);
      sessionRef.current = session;
      applyState(session);
      scheduleCommit();
      startHeartbeat();
    };

    const onVisibility = () => {
      if (isPageHidden()) {
        stopCommit();
        heartbeat(true);
        stopHeartbeat();
      } else {
        syncVisit();
      }
    };

    const onPageShow = () => {
      if (!isPageHidden()) syncVisit();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== ownerKey) return;
      const session = sessionRef.current;
      if (!session || session.ownerKey !== ownerKey) return;
      const latest = readCatchUpRecord(storage, ownerKey);
      if (isDismissedByRecord(session, latest)) {
        stopCommit();
        const next: CatchUpSession = { ...session, since: null, dismissed: true, committed: true };
        sessionRef.current = next;
        applyState(next);
      }
    };

    syncVisit();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    return () => {
      cancelled = true;
      stopCommit();
      stopHeartbeat();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
    };
  }, [ownerKey, active, hasItems]);

  const dismiss = useCallback(() => {
    const storage = safeLocalStorage();
    const current = sessionRef.current?.ownerKey === ownerKey ? sessionRef.current : null;
    const existing = readCatchUpRecord(storage, ownerKey);
    const nowSec = toUnixSeconds(Date.now());
    const nextRecord = buildDismissRecord(existing, {
      since: current?.since ?? null,
      items: itemsRef.current,
      nowSec,
    });
    writeCatchUpRecord(storage, ownerKey, nextRecord);
    sessionRef.current = {
      ownerKey,
      since: null,
      dismissed: true,
      lastActive: nextRecord.lastVisit,
      committed: true,
    };
    setState({ ownerKey, since: null, dismissed: true });
  }, [ownerKey]);

  const since = state.ownerKey === ownerKey && !state.dismissed ? state.since : null;
  return { since, dismiss, ownerKey };
}
