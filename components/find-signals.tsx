"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleAlert, Clock, PencilLine, Radio } from "lucide-react";
import { Dialog } from "@/components/common";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { api } from "@/lib/client";
import {
  MAX_OPEN_HOURS, SIGNAL_INTENTIONS, SIGNAL_LABELS, SIGNAL_TTLS,
  formatSignalExpiry, validateFindSignal, type FindSignal, type SignalIntention,
} from "@/lib/find-signals";
import "./find-signals.css";

const MAX_TIMER_MS = 2_147_483_647;
const DAY_MS = 86_400_000;

export function FindSignals({
  username,
  owner,
  signal,
  onChange,
}: {
  username: string;
  owner?: string;
  signal?: FindSignal | null;
  onChange?: (signal: FindSignal | null) => void;
}) {
  const isOwner = !!owner && owner === username;
  const key = `${username}:${owner ?? ""}`;
  const [local, setLocal] = useState<{ username: string; base: FindSignal | null | undefined; value: FindSignal | null } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [intentions, setIntentions] = useState<SignalIntention[]>([]);
  const [openHours, setOpenHours] = useState("");
  const [ttlDays, setTtlDays] = useState<number>(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const closing = useRef(false);

  const effective = local && local.username === username && local.base === signal ? local.value : (signal ?? null);
  const active = effective && (now === null || effective.expiresAt > now) ? effective : null;
  const editing = isOwner && editingKey === key;
  useVisualViewport(editing);

  useEffect(() => {
    if (!effective) return;
    let timer = 0;
    const sync = () => {
      const current = Date.now();
      setNow(current);
      const remaining = effective.expiresAt - current;
      if (remaining > 0) timer = window.setTimeout(sync, Math.min(remaining, MAX_TIMER_MS));
    };
    timer = window.setTimeout(sync, 0);
    const wake = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      sync();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [effective]);

  async function finish(done: () => void) {
    if (closing.current) return;
    closing.current = true;
    const dialog = formRef.current?.closest("dialog");
    if (dialog && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.classList.add("find-signals-exit");
      await Promise.allSettled(dialog.getAnimations().map((a) => a.finished));
    }
    dialog?.close();
    done();
  }

  function openEditor() {
    const current = Date.now();
    const live = effective && effective.expiresAt > current ? effective : null;
    const remainingDays = live ? Math.ceil((live.expiresAt - current) / DAY_MS) : 7;
    setNow(current);
    setIntentions(live?.intentions ?? []);
    setOpenHours(live?.openHours ?? "");
    setTtlDays(SIGNAL_TTLS.find((d) => d >= remainingDays) ?? 30);
    setError("");
    closing.current = false;
    setEditingKey(key);
  }

  function closeEditor() {
    if (busy) return;
    void finish(() => setEditingKey(null));
  }

  function toggle(item: SignalIntention) {
    setIntentions((prev) => prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]);
    setError("");
  }

  async function save(action: "set" | "clear") {
    if (!owner || owner !== username || busy || closing.current) return;
    setError("");
    try {
      if (action === "set") validateFindSignal({ intentions, openHours, ttlDays }, owner);
      setBusy(true);
      const payload = action === "clear"
        ? { action: "clear", owner }
        : { action: "set", owner, signal: { intentions, openHours, ttlDays } };
      const res = await api<{ signal: FindSignal | null }>("/api/find/signals", payload, true);
      const current = Date.now();
      const next = res.signal && res.signal.expiresAt > current ? res.signal : null;
      await finish(() => {
        setLocal({ username, base: signal, value: next });
        setNow(current);
        setEditingKey(null);
        onChange?.(next);
      });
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

  if (!active && !isOwner) return null;

  const expiry = active && now !== null ? formatSignalExpiry(active.expiresAt, now) : "";

  return <>
    <div className="find-signals" aria-label={active ? `Signals for @${username}` : undefined}>
      {active && <div className="find-signals-row">
        <Radio size={14} aria-hidden="true" className="find-signals-icon" />
        <span className="find-signals-list">
          {active.intentions.map((item) => <span key={item} className="find-signals-chip">{SIGNAL_LABELS[item]}</span>)}
          {active.openHours && <span className="find-signals-hours" dir="auto"><Clock size={13} aria-hidden="true" />{active.openHours}</span>}
          {expiry && <span className="find-signals-expiry">{expiry}</span>}
        </span>
      </div>}
      {isOwner && <button type="button" className="find-signals-trigger"
        aria-label={active ? `Edit signal for @${username}` : "Set signal"} onClick={openEditor}>
        {active ? <PencilLine size={14} aria-hidden="true" /> : <Radio size={14} aria-hidden="true" />}
        <span>{active ? "Edit" : "Signal"}</span>
      </button>}
    </div>
    {editing && <Dialog close={closeEditor} className="find-signals-dialog" label={active ? "Edit signal" : "Set signal"}>
      <form ref={formRef} className="find-signals-form" aria-busy={busy} onSubmit={submit}>
        <header><h2>{active ? "Edit signal" : "Signal"}</h2></header>
        <div className="find-signals-body">
          <div className="find-signals-choices" role="group" aria-label="Intentions">
            {SIGNAL_INTENTIONS.map((item) => <button key={item} type="button" aria-pressed={intentions.includes(item)}
              disabled={busy} onClick={() => toggle(item)}>{SIGNAL_LABELS[item]}</button>)}
          </div>
          <label className="find-signals-field">Open hours
            <input type="text" dir="auto" maxLength={MAX_OPEN_HOURS * 4} value={openHours} disabled={busy}
              placeholder="Tue–Thu 10–12 UTC" autoComplete="off"
              onChange={(e) => { setOpenHours(e.target.value); setError(""); }} />
          </label>
          <div className="find-signals-ttls" role="group" aria-label="Expiry">
            {SIGNAL_TTLS.map((days) => <button key={days} type="button" aria-pressed={ttlDays === days}
              disabled={busy} onClick={() => setTtlDays(days)}>{days === 1 ? "24h" : `${days}d`}</button>)}
          </div>
          {error && <p className="find-signals-error" role="alert"><CircleAlert size={15} aria-hidden="true" />{error}</p>}
        </div>
        <footer>
          {active && <button type="button" className="find-signals-danger" disabled={busy} onClick={() => void save("clear")}>Clear</button>}
          <button type="button" disabled={busy} onClick={closeEditor}>Cancel</button>
          <button type="submit" className="find-signals-save" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </footer>
      </form>
    </Dialog>}
  </>;
}
