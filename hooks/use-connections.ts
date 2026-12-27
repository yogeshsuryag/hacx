"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { Connection } from "@/lib/connections";

type State = { owner: string; rows?: Connection[]; error?: string };

/** Keep private summaries in memory and hide them synchronously on account changes. */
export function useConnections(owner: string | undefined, active: boolean) {
  const [state, setState] = useState<State>();
  const generation = useRef(0);
  const cancel = useCallback(() => { generation.current++; }, []);
  const refresh = useCallback(async () => {
    if (!owner || document.hidden) return;
    const token = ++generation.current;
    try {
      const { connections } = await api<{ connections: Connection[] }>(
        "/api/connections?owner=" + encodeURIComponent(owner), undefined, true,
      );
      if (token === generation.current) setState({ owner, rows: connections });
    } catch (error) {
      if (token !== generation.current) return;
      const expired = (error as { status?: number }).status === 401;
      setState(prev => ({
        owner, rows: !expired && prev?.owner === owner ? prev.rows : undefined,
        error: expired ? "Sign in again to see your inbox." : "Couldn’t refresh your inbox.",
      }));
    }
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    const update = () => void refresh();
    update();
    const timer = window.setInterval(update, active ? 30000 : 120000);
    window.addEventListener("online", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancel();
      window.clearInterval(timer);
      window.removeEventListener("online", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [owner, active, refresh, cancel]);

  const change = useCallback((peer: string, connection: Connection | null) => {
    if (!owner) return;
    ++generation.current;
    setState(prev => {
      const rows = prev?.owner === owner ? prev.rows ?? [] : [];
      const old = rows.find(row => row.peer === peer);
      if (connection && old && old.updated > connection.updated) return prev;
      const next = rows.filter(row => row.peer !== peer);
      if (connection) next.push(connection);
      return { owner, rows: next.sort((a, b) => b.updated - a.updated) };
    });
  }, [owner]);

  const current = owner && state?.owner === owner ? state : undefined;
  return {
    rows: current?.rows, error: current?.error,
    unread: !!current?.rows?.some(row => row.unread),
    change, refresh,
  };
}

export type Inbox = ReturnType<typeof useConnections>;
