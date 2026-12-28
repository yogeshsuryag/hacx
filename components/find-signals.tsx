"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CircleAlert, Clock, PencilLine, Radio } from "lucide-react";
import { api } from "@/lib/client";
import {
  MAX_OPEN_HOURS, SIGNAL_INTENTIONS, SIGNAL_LABELS, SIGNAL_TTLS,
  formatSignalExpiry, type FindSignal, type SignalIntention,
} from "@/lib/find-signals";
import "./find-signals.css";

const MAX_TIMER_MS = 2_147_483_647;

export function FindSignals({ username, owner }: { username: string; owner?: string | null }) {
  const isOwner = !!owner && owner === username;
  const key = `${username}:${owner ?? ""}`;
  const [state, setState] = useState<{ key: string; signal: FindSignal | null; now: number } | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [intentions, setIntentions] = useState<SignalIntention[]>([]);
  const [openHours, setOpenHours] = useState("");
  const [ttlDays, setTtlDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loaded = state?.key === key;
  const snapshotNow = state?.now ?? 0;
  const active = loaded && state?.signal && state.signal.expiresAt > snapshotNow ? state.signal : null;
  const editing = isOwner && editingKey === key;

  useEffect(() => {
    let alive = true;
    void api<{ signal: FindSignal | null }>("/api/find/signals?user=" + encodeURIComponent(username), undefined, true)
      .then((res) => {
        if (!alive) return;
        const now = Date.now();
        setState({ key, signal: res.signal && res.signal.expiresAt > now ? res.signal : null, now });
      })
      .catch(() => { if (alive) setState({ key, signal: null, now: Date.now() }); });
    return () => { alive = false; };
  }, [key, username]);

  useEffect(() => {
    if (!active) return;
    const wait = Math.max(0, Math.min(active.expiresAt - snapshotNow, MAX_TIMER_MS));
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setState((prev) => prev && prev.key === key ? { ...prev, signal: prev.signal && prev.signal.expiresAt > now ? prev.signal : null, now } : prev);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [active, key, snapshotNow]);

  function openEditor() {
    setIntentions(active?.intentions ?? []);
    setOpenHours(active?.openHours ?? "");
    setTtlDays(7);
    setError("");
    setEditingKey(key);
  }

  function toggle(item: SignalIntention) {
    setIntentions((prev) => prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]);
    setError("");
  }

  async function save(action: "set" | "clear") {
    if (!isOwner || busy) return;
    setError("");
    setBusy(true);
    try {
      const payload = action === "clear"
        ? { action: "clear", owner }
        : { action: "set", owner, signal: { intentions, openHours, ttlDays } };
      const res = await api<{ signal: FindSignal | null }>("/api/find/signals", payload, true);
      const now = Date.now();
      setState({ key, signal: res.signal && res.signal.expiresAt > now ? res.signal : null, now });
      setEditingKey(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t update signal.");
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void save("set");
  }

  if (!loaded || (!active && !isOwner)) return null;

  if (editing) {
    return <form className="find-signals find-signals-form" aria-label="Edit signal" aria-busy={busy}
      onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape" && !busy) setEditingKey(null); }}>
      <div className="find-signals-choices" role="group" aria-label="Intentions">
        {SIGNAL_INTENTIONS.map((item) => <button key={item} type="button" aria-pressed={intentions.includes(item)}
          disabled={busy} onClick={() => toggle(item)}>{SIGNAL_LABELS[item]}</button>)}
      </div>
      <input type="text" maxLength={MAX_OPEN_HOURS} value={openHours} disabled={busy}
        placeholder="Open hours" aria-label="Open hours" onChange={(e) => { setOpenHours(e.target.value); setError(""); }} />
      <div className="find-signals-ttls" role="group" aria-label="Expiry">
        {SIGNAL_TTLS.map((days) => <button key={days} type="button" aria-pressed={ttlDays === days}
          disabled={busy} onClick={() => setTtlDays(days)}>{days === 1 ? "24h" : `${days}d`}</button>)}
      </div>
      {error && <p className="find-signals-error" role="alert"><CircleAlert size={15} />{error}</p>}
      <div className="find-signals-actions">
        {active && <button type="button" className="find-signals-danger" disabled={busy} onClick={() => void save("clear")}>Clear</button>}
        <button type="button" disabled={busy} onClick={() => setEditingKey(null)}>Cancel</button>
        <button type="submit" className="find-signals-save" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>;
  }

  const expiry = active ? formatSignalExpiry(active.expiresAt, snapshotNow) : "";
  return <div className="find-signals" aria-label={active ? `Signals for @${username}` : undefined}>
    {active && <div className="find-signals-row">
      <Radio size={14} aria-hidden="true" className="find-signals-icon" />
      <span className="find-signals-list">
        {active.intentions.map((item) => <span key={item} className="find-signals-chip">{SIGNAL_LABELS[item]}</span>)}
        {active.openHours && <span className="find-signals-hours"><Clock size={13} aria-hidden="true" />{active.openHours}</span>}
        {expiry && <span className="find-signals-expiry">{expiry}</span>}
      </span>
    </div>}
    {isOwner && <button type="button" className="find-signals-trigger"
      aria-label={active ? `Edit signal for @${username}` : "Set signal"} onClick={openEditor}>
      {active ? <PencilLine size={14} aria-hidden="true" /> : <Radio size={14} aria-hidden="true" />}
      <span>{active ? "Edit" : "Signal"}</span>
    </button>}
  </div>;
}
