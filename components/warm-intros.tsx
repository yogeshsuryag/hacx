"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleAlert, UsersRound } from "lucide-react";
import { Avatar, Dialog } from "@/components/common";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { api } from "@/lib/client";
import type { WarmIntro } from "@/lib/warm-intros";
import "./warm-intros.css";

const ENDPOINT = "/api/connections/introductions";
const INTRO_MAX = 280;
const EMPTY: WarmIntro[] = [];
const STATE_LABELS: Record<WarmIntro["state"], string> = { sent: "Sent", received: "Invite", waiting: "Waiting", ready: "Ready" };

type IntroAction = "accept" | "decline" | "withdraw" | "dismiss";
type Store = { owner: string; items: WarmIntro[]; loading: boolean; error: string };

const errorText = (err: unknown, fallback: string) => err instanceof Error && err.message ? err.message : fallback;
const asList = (items: unknown) => (Array.isArray(items) ? (items as WarmIntro[]) : EMPTY);

function formatExpiry(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const date = new Date(ms);
  return { iso: date.toISOString(), label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) };
}

const nameBtn = (name: string, openProfile: (name: string) => void) => (
  <button type="button" className="warm-name" onClick={() => openProfile(name)}>@{name}</button>
);

export function useWarmIntros(owner: string | undefined, active: boolean) {
  const [state, setState] = useState<Store>();
  const generation = useRef(0);
  const ownerRef = useRef(owner);
  useEffect(() => { ownerRef.current = owner; }, [owner]);

  const load = useCallback(async () => {
    if (!owner) return;
    const token = ++generation.current;
    setState(prev => ({ owner, items: prev?.owner === owner ? prev.items : EMPTY, loading: true, error: "" }));
    try {
      const res = await api<{ introductions: WarmIntro[] }>(`${ENDPOINT}?owner=${encodeURIComponent(owner)}`, undefined, true);
      if (token !== generation.current || ownerRef.current !== owner) return;
      setState({ owner, items: asList(res.introductions), loading: false, error: "" });
    } catch (err) {
      if (token !== generation.current || ownerRef.current !== owner) return;
      const expired = (err as { status?: number }).status === 401;
      setState(prev => ({ owner, items: !expired && prev?.owner === owner ? prev.items : EMPTY, loading: false, error: expired ? "Sign in again to see introductions." : errorText(err, "Couldn’t load introductions.") }));
    }
  }, [owner]);

  const refresh = useCallback(() => { void load(); }, [load]);
  const update = useCallback((items: WarmIntro[]) => { if (owner) { ++generation.current; setState({ owner, items, loading: false, error: "" }); } }, [owner]);

  const cancelRead = useCallback(() => { generation.current++; }, []);
  useEffect(() => {
    if (!owner) return;
    const sync = () => { if (active && !document.hidden) void load(); };
    const timer = active ? window.setTimeout(sync, 0) : undefined;
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("online", sync);
    return () => {
      window.clearTimeout(timer);
      cancelRead();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("online", sync);
    };
  }, [owner, active, load, cancelRead]);

  const current = owner && state?.owner === owner ? state : undefined;
  return { introductions: current?.items ?? EMPTY, loading: current?.loading ?? false, error: current?.error ?? "", refresh, update };
}

function IntroDialog({ owner, contacts, onSaved, onClose }: {
  owner: string; contacts: readonly string[]; onSaved: (items: WarmIntro[]) => void; onClose: () => void;
}) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const closing = useRef(false);
  useVisualViewport(true);

  const trimmed = text.trim();
  const valid = Boolean(first && second && first !== second && trimmed && trimmed.length <= INTRO_MAX);

  async function finish(done: () => void) {
    if (closing.current) return;
    closing.current = true;
    const dialog = formRef.current?.closest("dialog");
    if (dialog && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.classList.add("warm-exit");
      await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
    }
    dialog?.close();
    done();
  }

  function close() { if (!busy) void finish(onClose); }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy || closing.current) return;
    setBusy(true);
    setError("");
    try {
      const res = await api<{ introductions: WarmIntro[] }>(ENDPOINT, { owner, action: "propose", first, second, text: trimmed }, true);
      await finish(() => onSaved(asList(res.introductions)));
    } catch (err) {
      setBusy(false);
      setError(errorText(err, "Couldn’t send introduction. Try again."));
    }
  }

  const pick = (label: string, value: string, other: string, onChange: (v: string) => void) => (
    <label>{label}
      <select value={value} required disabled={busy} onChange={e => { onChange(e.target.value); setError(""); }}>
        <option value="">Select a contact</option>
        {contacts.map(name => <option key={name} value={name} disabled={name === other}>@{name}</option>)}
      </select>
    </label>
  );

  return (
    <Dialog close={close} className="warm-dialog" label="Introduce two people">
      <form ref={formRef} onSubmit={submit} aria-busy={busy}>
        <header><h2>Introduce two people</h2></header>
        <div className="warm-fields">
          {pick("First person", first, second, setFirst)}
          {pick("Second person", second, first, setSecond)}
          <label>Private note
            <textarea rows={3} maxLength={INTRO_MAX} required disabled={busy} value={text}
              onChange={e => { setText(e.target.value); setError(""); }}
              onKeyDown={e => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && valid) {
                  e.preventDefault();
                  formRef.current?.requestSubmit();
                }
              }} />
          </label>
          {error && <p className="warm-dialog-error" role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>}
        </div>
        <footer>
          <span className="warm-count">{text.length}/{INTRO_MAX}</span>
          <button type="submit" className="warm-btn is-primary" disabled={!valid || busy}>{busy ? "Sending…" : "Send introduction"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

export function WarmIntroductions({ owner, contacts, data, openProfile }: {
  owner: string; contacts: readonly string[]; data: ReturnType<typeof useWarmIntros>; openProfile: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const busyRef = useRef<string | null>(null);
  const ownerRef = useRef(owner);
  useEffect(() => { ownerRef.current = owner; }, [owner]);

  const choices = useMemo(() => Array.from(new Set(contacts.map(name => name.trim()).filter(name => name && name !== owner))), [contacts, owner]);
  const canPropose = choices.length >= 2;

  async function act(id: string, action: IntroAction) {
    if (busyRef.current) return;
    busyRef.current = id;
    setBusyId(id);
    setRowError(null);
    try {
      const res = await api<{ introductions: WarmIntro[] }>(ENDPOINT, { owner, action, id }, true);
      if (ownerRef.current === owner) data.update(asList(res.introductions));
    } catch (err) {
      if (ownerRef.current === owner) setRowError({ id, message: errorText(err, "Couldn’t update introduction. Try again.") });
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  }

  if (!data.introductions.length && !data.error && !canPropose && !open) return null;

  return (
    <section className="warm-intros" aria-label="Introductions" aria-busy={data.loading}>
      {canPropose && <button type="button" className="warm-trigger" onClick={() => setOpen(true)}><UsersRound size={17} aria-hidden="true" /><span>Introduce two people</span></button>}
      {data.error && <div className="warm-error" role="alert"><span>{data.error}</span><button type="button" className="warm-btn" onClick={data.refresh}>Retry</button></div>}
      {data.introductions.map(item => {
        const isProposer = item.by === owner;
        const other = item.first === owner ? item.second : item.first;
        const pending = busyId === item.id;
        const expiry = item.state === "ready" ? null : formatExpiry(item.expires);
        const subject = isProposer ? `between @${item.first} and @${item.second}` : `to @${other}`;
        const btn = (label: string, action: IntroAction, primary = false) => (
          <button type="button" className={`warm-btn${primary ? " is-primary" : ""}`} disabled={pending}
            aria-label={`${label} introduction ${subject}`} onClick={() => void act(item.id, action)}>{label}</button>
        );
        return (
          <article key={item.id} className="warm-row" data-state={item.state} aria-busy={pending}>
            <Avatar name={isProposer ? item.first : other} size={40} onClick={() => openProfile(isProposer ? item.first : other)} />
            <div className="warm-main">
              <div className="warm-meta">
                <span className="warm-pair">
                  {isProposer ? <>{nameBtn(item.first, openProfile)}<span aria-hidden="true">&amp;</span>{nameBtn(item.second, openProfile)}</> : <>{nameBtn(other, openProfile)}<span className="warm-by">via @{item.by}</span></>}
                </span>
                <span className="warm-state">{STATE_LABELS[item.state]}</span>
                {expiry && <time dateTime={expiry.iso} aria-label={`Expires ${expiry.label}`}>{expiry.label}</time>}
              </div>
              <p className="warm-text">{item.text}</p>
              {rowError?.id === item.id && <p className="warm-row-error" role="alert">{rowError.message}</p>}
              <div className="warm-actions">
                {item.state === "received" && <>{btn("Accept", "accept", true)}{btn("Decline", "decline")}</>}
                {item.state === "sent" && btn("Withdraw", "withdraw")}
                {item.state === "waiting" && btn("Withdraw", isProposer ? "withdraw" : "decline")}
                {item.state === "ready" && (
                  <>
                    {!isProposer && <button type="button" className="warm-btn is-primary" aria-label={`Open @${other}’s profile`} onClick={() => openProfile(other)}>Open profile</button>}
                    {btn("Dismiss", "dismiss")}
                  </>
                )}
              </div>
            </div>
          </article>
        );
      })}
      {open && <IntroDialog key={owner} owner={owner} contacts={choices} onClose={() => setOpen(false)}
        onSaved={items => { setOpen(false); if (ownerRef.current === owner) data.update(items); }} />}
    </section>
  );
}
