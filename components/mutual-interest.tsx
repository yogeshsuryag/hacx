"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Handshake, LockKeyhole } from "lucide-react";
import { Dialog } from "@/components/common";
import { api } from "@/lib/client";
import type { InterestEntry, InterestStatus } from "@/lib/mutual-interest";
import "./mutual-interest.css";

const CONFIRM_KEY = "hacx-interest-confirmed";
let confirmedMemory = false;

function hasConfirmed() {
  if (confirmedMemory) return true;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(CONFIRM_KEY) === "1";
  } catch {
    return false;
  }
}

function markConfirmed() {
  confirmedMemory = true;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CONFIRM_KEY, "1");
  } catch {
    /* Storage may be unavailable; in-memory confirmation still covers this session. */
  }
}

type State = { owner: string; entries: InterestEntry[]; error?: string };
type Busy = { owner: string; peer: string } | null;

/** Keep private interest state in memory, fetch once per active account, and refresh on visibility. */
export function useInterests(owner: string | undefined, active: boolean): {
  entries: InterestEntry[];
  toggle: (peer: string) => void;
  busy: string | null;
  error?: string;
  refresh: () => void;
} {
  const [state, setState] = useState<State>();
  const [busyState, setBusyState] = useState<Busy>(null);
  const ownerRef = useRef(owner);
  const entriesRef = useRef<InterestEntry[]>([]);
  const loadedRef = useRef<string | null>(null);
  const loadingRef = useRef<string | null>(null);
  const busyRef = useRef<Busy>(null);
  const generation = useRef(0);

  useLayoutEffect(() => {
    ownerRef.current = owner;
    entriesRef.current = owner && state?.owner === owner ? state.entries : [];
  });

  const load = useCallback(async (force = false) => {
    if (!owner || (!force && document.hidden)) return;
    if (!force && (loadedRef.current === owner || loadingRef.current === owner)) return;
    const token = ++generation.current;
    loadingRef.current = owner;
    try {
      const { interests } = await api<{ interests: InterestEntry[] }>(
        "/api/find/interest?owner=" + encodeURIComponent(owner),
        undefined,
        true,
      );
      if (token !== generation.current || ownerRef.current !== owner) return;
      loadedRef.current = owner;
      entriesRef.current = interests;
      setState({ owner, entries: interests });
    } catch (err) {
      if (token !== generation.current || ownerRef.current !== owner) return;
      const expired = (err as { status?: number }).status === 401;
      if (expired) {
        loadedRef.current = null;
        entriesRef.current = [];
      }
      setState((prev) => ({
        owner,
        entries: !expired && prev?.owner === owner ? prev.entries : [],
        error: expired ? "Sign in again to manage interest." : "Couldn’t refresh interest.",
      }));
    } finally {
      if (token === generation.current && loadingRef.current === owner) loadingRef.current = null;
    }
  }, [owner]);

  const invalidate = useCallback(() => { generation.current++; }, []);
  useEffect(() => {
    return () => {
      invalidate();
      loadedRef.current = null;
      loadingRef.current = null;
      busyRef.current = null;
    };
  }, [owner, invalidate]);

  useEffect(() => {
    if (!owner || !active) return;
    const timer = window.setTimeout(() => void load(true), 0);
    const onVisibility = () => {
      if (document.visibilityState === "visible" && busyRef.current?.owner !== owner) void load(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      invalidate();
      if (loadingRef.current === owner) loadingRef.current = null;
    };
  }, [owner, active, load, invalidate]);

  const toggle = useCallback((peer: string) => {
    if (!owner || !peer || peer === owner || busyRef.current?.owner === owner) return;
    const action = entriesRef.current.some((e) => e.peer === peer) ? "revoke" : "express";
    const lock: Busy = { owner, peer };
    busyRef.current = lock;
    setBusyState(lock);
    generation.current++;
    loadingRef.current = null;
    setState((prev) =>
      prev?.owner === owner && prev.error ? { owner, entries: prev.entries } : prev,
    );
    const payload =
      action === "express"
        ? { owner, action, peer, requestId: crypto.randomUUID() }
        : { owner, action, peer };
    void api<InterestStatus>("/api/find/interest", payload, true)
      .then((res) => {
        if (ownerRef.current !== owner) return;
        setState((prev) => {
          const rows = prev?.owner === owner ? prev.entries : [];
          const existing = rows.find((e) => e.peer === peer);
          const rest = rows.filter((e) => e.peer !== peer);
          const next = res.interested
            ? [{ peer: res.peer, mutual: res.mutual, created: existing?.created ?? Date.now() }, ...rest]
            : rest;
          entriesRef.current = next;
          return { owner, entries: next };
        });
      })
      .catch((err) => {
        if (ownerRef.current !== owner) return;
        const expired = (err as { status?: number }).status === 401;
        if (expired) {
          loadedRef.current = null;
          entriesRef.current = [];
        }
        setState((prev) => ({
          owner,
          entries: !expired && prev?.owner === owner ? prev.entries : [],
          error: expired
            ? "Sign in again to manage interest."
            : (err as Error).message || "Unable to save interest.",
        }));
      })
      .finally(() => {
        if (busyRef.current === lock) {
          busyRef.current = null;
          setBusyState((cur) => (cur === lock ? null : cur));
        }
      });
  }, [owner]);

  const refresh = useCallback(() => {
    if (owner) void load(true);
  }, [owner, load]);

  const current = owner && state?.owner === owner ? state : undefined;
  return {
    entries: current?.entries ?? [],
    toggle,
    busy: owner && busyState?.owner === owner ? busyState.peer : null,
    error: current?.error,
    refresh,
  };
}

export function InterestButton({
  peer,
  entry,
  busy,
  onToggle,
}: {
  peer: string;
  entry?: InterestEntry;
  busy: boolean;
  onToggle: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const label = entry?.mutual
    ? `Mutual interest with @${peer}. Remove interest`
    : entry
      ? `Interest expressed in @${peer}. Remove interest`
      : `Express private interest in @${peer}`;
  const title = entry?.mutual
    ? "Mutual interest"
    : entry
      ? "Private interest saved"
      : "Private interest";

  function handleClick() {
    if (busy) return;
    if (!entry && !hasConfirmed()) {
      setConfirmOpen(true);
      return;
    }
    onToggle();
  }

  function handleConfirm(event: FormEvent) {
    event.preventDefault();
    markConfirmed();
    setConfirmOpen(false);
    if (!busy) onToggle();
  }

  return <>
    <button
      type="button"
      className={`find-icon interest-button${entry ? " is-active" : ""}${entry?.mutual ? " is-mutual" : ""}`}
      aria-label={label}
      aria-pressed={!!entry}
      aria-busy={busy || undefined}
      title={title}
      disabled={busy}
      onClick={handleClick}
    >
      <Handshake size={18} strokeWidth={entry ? 2.25 : 1.75} aria-hidden="true" />
      {entry?.mutual && <i className="interest-dot" aria-hidden="true" />}
    </button>
    {confirmOpen && (
      <Dialog
        label="Private interest"
        className="interest-dialog"
        close={() => setConfirmOpen(false)}
      >
        <form className="interest-confirm" onSubmit={handleConfirm}>
          <LockKeyhole className="interest-confirm-icon" size={24} aria-hidden="true" />
          <h2>Express interest in @{peer}?</h2>
          <p>Only revealed if you both express interest.</p>
          <div className="interest-confirm-actions">
            <button
              type="button"
              className="interest-confirm-btn is-outline"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="interest-confirm-btn">
              Express interest
            </button>
          </div>
        </form>
      </Dialog>
    )}
  </>;
}
