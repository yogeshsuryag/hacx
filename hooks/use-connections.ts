"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { Connection } from "@/lib/connections";

type State = { owner: string; rows?: Connection[]; error?: string };

const ACTIVE_POLL_MS = 30000;
const IDLE_POLL_MS = 120000;
const isHidden = () => document.hidden || document.visibilityState === "hidden";

/** Keep private summaries in memory and wipe them on logout or account changes. */
export function useConnections(owner: string | undefined, active: boolean) {
  const [state, setState] = useState<State>();
  const [prevOwner, setPrevOwner] = useState(owner);
  if (prevOwner !== owner) {
    setPrevOwner(owner);
    if (state !== undefined) setState(undefined);
  }
  const generation = useRef(0);
  const inFlight = useRef<{ owner: string; token: number } | null>(null);
  const lastFetched = useRef<{ owner: string; at: number } | null>(null);
  const rowsRef = useRef<{ owner: string; rows: Connection[] } | null>(null);

  const load = useCallback(async (force: boolean) => {
    if (!owner || isHidden()) return;
    if (!force && inFlight.current?.owner === owner) return;
    const token = ++generation.current;
    inFlight.current = { owner, token };
    try {
      const { connections } = await api<{ connections: Connection[] }>(
        "/api/connections?owner=" + encodeURIComponent(owner), undefined, true,
      );
      if (token !== generation.current) return;
      lastFetched.current = { owner, at: Date.now() };
      rowsRef.current = { owner, rows: connections };
      setState({ owner, rows: connections });
    } catch (error) {
      if (token !== generation.current) return;
      const expired = (error as { status?: number }).status === 401;
      if (expired) rowsRef.current = null;
      setState(prev => ({
        owner, rows: !expired && prev?.owner === owner ? prev.rows : undefined,
        error: expired ? "Sign in again to see your inbox." : "Couldn’t refresh your inbox.",
      }));
    } finally {
      if (inFlight.current?.token === token) inFlight.current = null;
    }
  }, [owner]);

  const refresh = useCallback(() => load(true), [load]);

  useEffect(() => () => {
    generation.current++;
    inFlight.current = null;
    lastFetched.current = null;
    rowsRef.current = null;
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    const interval = active ? ACTIVE_POLL_MS : IDLE_POLL_MS;
    let timer: number | undefined;
    const poll = (force = false) => {
      if (isHidden()) return;
      const last = lastFetched.current;
      if (!force && last?.owner === owner && Date.now() - last.at < interval) return;
      void load(force);
    };
    const stop = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    const start = () => {
      stop();
      if (!isHidden()) timer = window.setInterval(() => poll(false), interval);
    };
    const onVisibility = () => {
      if (isHidden()) stop();
      else {
        poll(false);
        start();
      }
    };
    const onOnline = () => poll(true);

    poll(false);
    start();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [owner, active, load]);

  const change = useCallback((peer: string, connection: Connection | null) => {
    if (!owner) return;
    const cur = rowsRef.current;
    if (!cur || cur.owner !== owner) return;
    const old = cur.rows.find(row => row.peer === peer);
    if (connection && old && old.id === connection.id && old.updated > connection.updated) return;
    const next = cur.rows.filter(row => row.peer !== peer);
    if (connection) next.push(connection);
    const sorted = next.sort((a, b) => b.updated - a.updated || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    ++generation.current;
    inFlight.current = null;
    rowsRef.current = { owner, rows: sorted };
    setState(prev => prev?.owner === owner && prev.rows ? { owner, rows: sorted } : prev);
  }, [owner]);

  const current = owner && state?.owner === owner ? state : undefined;
  return {
    rows: current?.rows, error: current?.error,
    unread: !!current?.rows?.some(row => row.unread),
    change, refresh,
  };
}

export type Inbox = ReturnType<typeof useConnections>;
