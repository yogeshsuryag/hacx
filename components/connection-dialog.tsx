"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Flag, LockKeyhole, MoreHorizontal } from "lucide-react";
import { api } from "@/lib/client";
import type { Connection, DirectMessage } from "@/lib/connections";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { Avatar, Dialog, useDismissMenu } from "@/components/common";
import { ReportPanel, type ReportTarget } from "@/components/report-connection";
import "./connection-dialog.css";

const INTRO_MAX = 360, MESSAGE_MAX = 2000, POLL_MS = 5000;
type Stage = "intro" | "sent" | "received" | "chat";
type Control = "accept" | "decline" | "withdraw" | "disconnect" | "block";
type Outgoing = { requestId: string; text: string; status: "sending" | "sent" | "failed"; error?: string };
type LoadedMessage = DirectMessage & { requestId?: string };
type Conversation = { connection: Connection; messages: LoadedMessage[]; more: boolean };

const uuid = () => crypto.randomUUID();
const same = (a: Connection, b: Connection) => (Object.keys(a) as (keyof Connection)[]).every(k => a[k] === b[k]);

function MessageTime({ at }: { at: number }) {
  const date = new Date(at < 1e12 ? at * 1000 : at);
  const options: Intl.DateTimeFormatOptions = date.toDateString() === new Date().toDateString()
    ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  return <time dateTime={date.toISOString()}>{date.toLocaleString("en", options)}</time>;
}

function growField(field: HTMLTextAreaElement) {
  field.style.height = "auto";
  field.style.height = `${Math.min(field.scrollHeight, 128)}px`;
}

export function ConnectionDialog({ owner, peer, initial, onChange, onClose, lookingFor, drafts, viewProfile }: {
  lookingFor?: string; drafts: Map<string, string>; viewProfile: () => void;
  owner: string; peer: string; initial: Connection | null; onChange: (next: Connection | null) => void; onClose: () => void;
}) {
  const [conn, setConn] = useState<Connection | null>(initial);
  const [draft, setDraft] = useState(() => drafts.get(peer) || ""), [reply, setReply] = useState(() => drafts.get(initial?.id ?? "") || ""), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"disconnect" | "block" | null>(null), [menuOpen, setMenuOpen] = useState(false), [outbox, setOutbox] = useState<Outgoing[]>([]);
  const [report, setReport] = useState<{ target: ReportTarget | null } | null>(null);
  const [messages, setMessages] = useState<LoadedMessage[]>([]), [more, setMore] = useState(false), [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(""), [olderBusy, setOlderBusy] = useState(false), [olderError, setOlderError] = useState("");
  const [atBottom, setAtBottom] = useState(true), [missed, setMissed] = useState(false);
  const [prevOwner, setPrevOwner] = useState(owner);
  if (prevOwner !== owner) {
    setPrevOwner(owner);
    setConn(initial); setDraft(""); setReply(""); setBusy(null);
    setError(""); setConfirm(null); setMenuOpen(false); setOutbox([]); setReport(null);
    setMessages([]); setMore(false); setLoaded(false); setLoadError(""); setOlderBusy(false); setOlderError("");
    setAtBottom(true); setMissed(false);
  }
  const stage: Stage = conn ? (conn.state === "connected" ? "chat" : conn.state) : "intro";
  const connectedId = conn?.state === "connected" ? conn.id : null;

  const ownerRef = useRef(owner), connRef = useRef(conn), onChangeRef = useRef(onChange), onCloseRef = useRef(onClose), closed = useRef(false), busyRef = useRef<string | null>(null);
  useLayoutEffect(() => { onChangeRef.current = onChange; onCloseRef.current = onClose; });
  const introReq = useRef<{ id: string; text: string } | null>(null), readThrough = useRef<number | null>(null), confirmedRead = useRef<{ id: string; through: number } | null>(null), loadSeq = useRef(0), olderLoaded = useRef(false);
  const messagesRef = useRef<LoadedMessage[]>([]);
  const lastId = useRef(0), stick = useRef(true), hadConfirm = useRef(false), anchor = useRef<{ height: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (ownerRef.current === owner) return;
    ownerRef.current = owner;
    connRef.current = initial;
    messagesRef.current = [];
    olderLoaded.current = false;
    readThrough.current = null;
    confirmedRead.current = null;
    reportRef.current = false;
    busyRef.current = null;
    introReq.current = null;
    loadSeq.current++;
    lastId.current = 0;
    anchor.current = null;
    stick.current = true;
  }, [owner, initial]);
  const reportRef = useRef(false), reportBusyRef = useRef(false), reportReturnRef = useRef<HTMLElement | null>(null), reportScrollRef = useRef<{ top: number; stick: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null), logRef = useRef<HTMLDivElement>(null), textareaRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null), menuRef = useRef<HTMLDivElement>(null), optionsBtnRef = useRef<HTMLButtonElement>(null);

  const applyConn = useCallback((next: Connection | null) => {
    const prev = connRef.current;
    if (next && prev?.id === next.id && prev.updated > next.updated) return;
    if (prev?.state !== next?.state) {
      setError(""); setConfirm(null); setMenuOpen(false); reportRef.current = false; setReport(null);
      if (next?.state === "connected") {
        messagesRef.current = []; olderLoaded.current = false; readThrough.current = null; confirmedRead.current = null;
        setMessages([]); setMore(false); setLoaded(false); setLoadError(""); setOlderError(""); setOutbox([]);
        setAtBottom(true); setMissed(false);
      }
    }
    connRef.current = next;
    setConn(next);
    onChangeRef.current(next);
  }, []);

  const openReport = useCallback((target: ReportTarget | null, returnTo?: HTMLElement | null) => {
    reportReturnRef.current = returnTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    if (logRef.current) reportScrollRef.current = { top: logRef.current.scrollTop, stick: stick.current };
    setMenuOpen(false); setConfirm(null); setError("");
    reportRef.current = true;
    setReport({ target });
  }, []);

  const closeReport = useCallback((restoreFocus = true) => {
    if (reportBusyRef.current) return;
    reportRef.current = false;
    setReport(null);
    if (restoreFocus) {
      const saved = reportReturnRef.current;
      reportReturnRef.current = null;
      window.setTimeout(() => {
        if (closed.current) return;
        const target = saved && saved.isConnected
          ? saved
          : (textareaRef.current ?? optionsBtnRef.current ?? rootRef.current?.querySelector<HTMLElement>(".connection-report-link"));
        target?.focus({ preventScroll: true });
      }, 0);
    }
  }, []);

  const blockAfterReport = useCallback(() => {
    if (reportBusyRef.current) return;
    closeReport(false);
    setConfirm("block");
  }, [closeReport]);
  const dismiss = useCallback(async () => {
    if (closed.current) return;
    closed.current = true;
    const dialog = rootRef.current?.closest("dialog");
    if (dialog && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dialog.classList.add("connection-exit");
      await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
    }
    dialog?.close();
    onCloseRef.current();
  }, []);
  const finish = useCallback(() => {
    const cur = connRef.current;
    if (cur) drafts.delete(cur.id);
    onChangeRef.current(null);
    void dismiss();
  }, [drafts, dismiss]);
  function lock(action: string) { if (busyRef.current) return false; busyRef.current = action; setBusy(action); setError(""); return true; }
  function unlock() { busyRef.current = null; setBusy(null); }

  // Mark read only for the exact connection revision we rendered, while visible and not hidden by report.
  const markRead = useCallback((c: Connection) => {
    if (c.state !== "connected" || !c.unread || reportRef.current || readThrough.current === c.updated || document.visibilityState !== "visible") return;
    const through = c.updated;
    readThrough.current = through;
    void api<{ connection?: Connection }>("/api/connections", { owner, action: "read", id: c.id, through }, true).then(result => {
      if (closed.current || ownerRef.current !== owner) return;
      const ack = result?.connection;
      if (ack && ack.id === c.id && ack.updated === through && ack.unread) {
        if (readThrough.current === through) readThrough.current = null;
        return;
      }
      confirmedRead.current = { id: c.id, through };
      const cur = connRef.current; if (cur && cur.id === c.id && cur.updated === through && cur.unread) applyConn({ ...cur, unread: false });
    }).catch(() => { if (readThrough.current === through) readThrough.current = null; });
  }, [owner, applyConn]);

  const loadLatest = useCallback((id: string) => {
    const token = ++loadSeq.current;
    return api<Conversation>(`/api/connections?owner=${encodeURIComponent(owner)}&id=${encodeURIComponent(id)}`, undefined, true).then(result => {
      if (closed.current || ownerRef.current !== owner || token !== loadSeq.current) return;
      const cur = connRef.current;
      if (!cur || cur.state !== "connected" || cur.id !== id) return;
      // Keep pages already loaded by "Show earlier" only when the latest page overlaps existing IDs.
      const prev = messagesRef.current;
      const keep = olderLoaded.current && prev.length > 0 && result.messages.length > 0;
      const nextIds = keep ? new Set(result.messages.map(m => m.id)) : null;
      const overlaps = !!nextIds && prev.some(m => nextIds.has(m.id));
      let next: LoadedMessage[];
      if (overlaps) {
        const oldest = result.messages[0].id;
        next = [...prev.filter(m => m.id < oldest), ...result.messages];
      } else {
        next = result.messages;
        olderLoaded.current = false;
        setMore(result.more);
      }
      messagesRef.current = next;
      setMessages(next);
      setLoaded(true); setLoadError("");
      const confirmedReqIds = new Set<string>();
      for (const m of next) {
        if (m.by === owner && typeof m.requestId === "string" && m.requestId.length > 0) {
          confirmedReqIds.add(m.requestId.toLowerCase());
        }
      }
      const settled = (p: Outgoing) => p.status === "sent" || confirmedReqIds.has(p.requestId.toLowerCase());
      setOutbox(list => list.some(settled) ? list.filter(p => !settled(p)) : list);
      const c = result.connection;
      const confirmed = confirmedRead.current?.id === c.id && confirmedRead.current.through === c.updated;
      const observed = c.unread && confirmed ? { ...c, unread: false } : c;
      if (!same(cur, observed)) applyConn(observed);
      if (stick.current && !reportRef.current) markRead(observed);
    }).catch((reason: Error) => {
      const cur = connRef.current;
      if (closed.current || ownerRef.current !== owner || token !== loadSeq.current || cur?.id !== id) return;
      const status = (reason as { status?: number }).status;
      if (status === 404) { finish(); return; }
      if (status === 401) {
        messagesRef.current = []; olderLoaded.current = false; readThrough.current = null; confirmedRead.current = null;
        stick.current = true; lastId.current = 0; anchor.current = null;
        setMessages([]); setMore(false); setLoaded(false); setMissed(false);
        setError(""); setLoadError("Sign in again to view messages.");
        return;
      }
      setLoadError(reason.message || "Couldn’t load messages.");
    });
  }, [owner, applyConn, markRead, finish]);

  const checkList = useCallback(async () => {
    if (!owner || closed.current) return;
    const before = connRef.current;
    try {
      const data = await api<{ connections: Connection[] }>(`/api/connections?owner=${encodeURIComponent(owner)}`, undefined, true);
      if (closed.current || busyRef.current || before !== connRef.current || connRef.current?.state === "connected") return;
      const found = data.connections.find(c => c.peer === peer) ?? null, cur = connRef.current;
      if (!found) { if (cur) finish(); } else if (!cur || !same(cur, found)) applyConn(found);
    } catch { /* Background polling stays quiet; explicit actions surface their own errors. */ }
  }, [owner, peer, applyConn, finish]);

  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);

  // Open intros and pending requests watch for both sides’ changes while visible.
  useEffect(() => {
    if (connectedId) return;
    const tick = () => { if (document.visibilityState === "visible" && !busyRef.current) void checkList(); };
    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearTimeout(initial); clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [connectedId, checkList]);

  // Connected chats reset once on entry, then poll the open conversation while visible.
  useEffect(() => {
    if (!connectedId) return;
    olderLoaded.current = false; readThrough.current = null; confirmedRead.current = null; stick.current = true; lastId.current = 0; anchor.current = null;
    const tick = () => { if (document.visibilityState === "visible" && !closed.current) void loadLatest(connectedId); };
    const initial = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearTimeout(initial); clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [connectedId, loadLatest]);

  useEffect(() => {
    const log = logRef.current;
    if (!log || stage !== "chat" || !loaded || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (stick.current) log.scrollTop = log.scrollHeight; });
    observer.observe(log); return () => observer.disconnect();
  }, [stage, loaded]);

  useLayoutEffect(() => {
    const log = logRef.current;
    if (!log) return;
    if (anchor.current) { log.scrollTop = log.scrollHeight - anchor.current.height + anchor.current.top; anchor.current = null; return; }
    const last = messages[messages.length - 1], grew = !!last && last.id !== lastId.current;
    if (last) lastId.current = last.id;
    if (stick.current || outbox.some(p => p.status !== "sent") || (grew && last?.by === owner)) { log.scrollTop = log.scrollHeight; setAtBottom(true); setMissed(false); }
    else if (grew) setMissed(true);
  }, [messages, outbox, owner]);


  useLayoutEffect(() => {
    if (report) return;
    const saved = reportScrollRef.current;
    if (!saved) return;
    reportScrollRef.current = null;
    const log = logRef.current;
    if (log) {
      stick.current = saved.stick;
      log.scrollTop = saved.stick ? log.scrollHeight : saved.top;
    }
    if (saved.stick && connRef.current) markRead(connRef.current);
  }, [report, markRead]);

  useEffect(() => {
    if (confirm) { hadConfirm.current = true; cancelRef.current?.focus({ preventScroll: true }); }
    else if (hadConfirm.current) { hadConfirm.current = false; (textareaRef.current ?? rootRef.current?.querySelector<HTMLElement>(".connection-accept button"))?.focus({ preventScroll: true }); }
  }, [confirm]);

  const reveal = useCallback(() => window.setTimeout(() => {
    const log = logRef.current;
    if (connRef.current?.state === "connected" && !reportRef.current) { if (log && stick.current) log.scrollTop = log.scrollHeight; }
    else rootRef.current?.querySelector<HTMLElement>("textarea:focus")?.scrollIntoView({ block: "nearest" });
  }, 60), []);
  useVisualViewport(true, reveal);
  useDismissMenu(menuOpen, () => setMenuOpen(false), menuRef);

  async function sendIntro(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || text.length > INTRO_MAX || !lock("intro")) return;
    if (introReq.current?.text !== text) introReq.current = { id: uuid(), text };
    try {
      const result = await api<{ connection: Connection }>("/api/connections", { owner, action: "request", peer, text, requestId: introReq.current.id }, true);
      if (!closed.current) { introReq.current = null; drafts.delete(peer); setDraft(""); applyConn(result.connection); }
    } catch (reason) { if (!closed.current) setError((reason as Error).message); }
    finally { if (!closed.current) unlock(); }
  }

  async function act(action: Control) {
    const cur = connRef.current;
    if (!cur || !lock(action)) return;
    try {
      const result = await api<{ connection: Connection | null }>("/api/connections", { owner, action, id: cur.id }, true);
      if (closed.current) return;
      setConfirm(null);
      if (result.connection) applyConn(result.connection); else finish();
    } catch (reason) { if (!closed.current) setError((reason as Error).message); }
    finally { if (!closed.current) unlock(); }
  }

  async function deliver(item: Outgoing) {
    const cur = connRef.current;
    if (!cur || cur.state !== "connected") return;
    const patch = (change: Partial<Outgoing>) => setOutbox(list => list.map(p => p.requestId === item.requestId ? { ...p, ...change } : p));
    patch({ status: "sending" });
    try {
      const result = await api<{ connection: Connection }>("/api/connections", { owner, action: "send", id: cur.id, text: item.text, requestId: item.requestId }, true);
      if (closed.current || ownerRef.current !== owner) return;
      patch({ status: "sent" });
      if (result.connection) applyConn(result.connection);
      void loadLatest(cur.id);
    } catch (reason) { if (!closed.current && ownerRef.current === owner) patch({ status: "failed", error: (reason as Error).message || "Not sent." }); }
  }

  function submitReply(event?: FormEvent) {
    event?.preventDefault();
    const text = reply.trim();
    if (!loaded || !text || text.length > MESSAGE_MAX || connRef.current?.state !== "connected" || closed.current) return;
    const item: Outgoing = { requestId: uuid(), text, status: "sending" };
    stick.current = true; setOutbox(list => [...list, item]); drafts.delete(connRef.current.id); setReply("");
    if (textareaRef.current) { textareaRef.current.style.height = ""; textareaRef.current.focus({ preventScroll: true }); }
    void deliver(item);
  }

  function onReplyKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submitReply(); }
  }

  async function loadOlder() {
    const cur = connRef.current, oldest = messagesRef.current[0]?.id, log = logRef.current;
    if (!cur || cur.state !== "connected" || oldest === undefined || !more || olderBusy || closed.current) return;
    if (log) anchor.current = { height: log.scrollHeight, top: log.scrollTop };
    setOlderBusy(true); setOlderError("");
    try {
      const result = await api<Conversation>(`/api/connections?owner=${encodeURIComponent(owner)}&id=${encodeURIComponent(cur.id)}&before=${oldest}`, undefined, true);
      if (closed.current || ownerRef.current !== owner || connRef.current?.id !== cur.id || connRef.current?.state !== "connected" || messagesRef.current[0]?.id !== oldest) { anchor.current = null; return; }
      if (!result.messages.length) anchor.current = null;
      const current = messagesRef.current, seen = new Set(current.map(m => m.id));
      const next = [...result.messages.filter(m => !seen.has(m.id)), ...current];
      messagesRef.current = next;
      setMessages(next);
      if (result.messages.length) olderLoaded.current = true; setMore(result.more);
    } catch (reason) { anchor.current = null; if (!closed.current && ownerRef.current === owner && connRef.current?.id === cur.id && messagesRef.current[0]?.id === oldest) setOlderError((reason as Error).message || "Couldn’t load earlier messages."); }
    finally { if (!closed.current) setOlderBusy(false); }
  }

  const label = report ? `Report @${peer}` : stage === "intro" ? `Send an intro to @${peer}` : stage === "received" ? `Intro from @${peer}` : stage === "sent" ? `Pending intro to @${peer}` : `Chat with @${peer}`;
  const introLeft = INTRO_MAX - draft.length, replyLeft = MESSAGE_MAX - reply.length, confirmText = confirm === "block" ? "Block" : "Disconnect";
  const reportCandidates: ReportTarget[] = conn && (stage === "chat" || stage === "received")
    ? [
        ...(stage === "chat" ? messages.filter(m => m.by !== owner).slice().reverse().map(m => ({ kind: "message" as const, id: m.id, text: m.text, at: m.at })) : []),
        ...(conn.startedBy !== owner ? [{ kind: "intro" as const, text: conn.intro }] : []),
      ]
    : [];
  const confirmBar = confirm && (
    <div className="connection-confirm" onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setConfirm(null); } }}>
      <strong dir="auto">{confirm === "block" ? `Block @${peer}?` : `Disconnect from @${peer}?`}</strong>
      <div className="connection-confirm-actions">
        <button type="button" className="connection-secondary" ref={cancelRef} onClick={() => setConfirm(null)} disabled={!!busy}>Cancel</button>
        <button type="button" className="connection-primary is-danger" onClick={() => void act(confirm)} disabled={!!busy}>{busy === confirm ? `${confirmText}ing…` : confirmText}</button>
      </div>
    </div>
  );

  return (
    <Dialog close={() => { if (report) closeReport(); else if (confirm) setConfirm(null); else if (!busyRef.current) void dismiss(); }} label={label} className={`connection-dialog connection-mode-${stage}`}>
      <div ref={rootRef} className="connection-shell">
        <header className="connection-head">
          <h2 dir="auto">{report ? `Report @${peer}` : <button type="button" onClick={viewProfile} aria-label={`View @${peer}’s profile`}>@{peer}</button>}</h2>
          <LockKeyhole size={14} aria-label="Private" />
          {stage === "chat" && !confirm && !report && (
            <div className="connection-options" ref={menuRef} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setMenuOpen(false); }}>
              <button ref={optionsBtnRef} type="button" className="icon-button" aria-label="Conversation options" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>
                <MoreHorizontal size={20} aria-hidden="true" />
              </button>
              {menuOpen && <div className="connection-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => openReport(null, optionsBtnRef.current)}>Report @{peer}</button>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setConfirm("disconnect"); }}>Disconnect</button>
                <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuOpen(false); setConfirm("block"); }}>Block @{peer}</button>
              </div>}
            </div>
          )}
        </header>
        {!report && error && <p className="connection-error" role="alert">{error}</p>}
        <div className="connection-body" key={report ? "report" : stage}>
          {report && conn && (
            <ReportPanel
              owner={owner} peer={peer} connectionId={conn.id}
              target={report.target} candidates={report.target ? [] : reportCandidates}
              onClose={() => closeReport()} onBlock={blockAfterReport}
              onBusyChange={next => { reportBusyRef.current = next; }}
            />
          )}
          {!report && stage === "intro" && (
            <form className="connection-intro" onSubmit={sendIntro}>
              <div className="connection-to"><Avatar name={peer} size={40} />{lookingFor ? <div dir="auto"><span>Looking for </span>{lookingFor}</div> : <strong dir="auto">@{peer}</strong>}</div>
              <textarea className="connection-field" rows={4} value={draft} maxLength={INTRO_MAX} readOnly={busy === "intro"}
                placeholder={`Write a personal intro to @${peer}`} aria-label={`Personal intro to @${peer}`} onFocus={reveal}
                onChange={e => { drafts.set(peer, e.target.value); setDraft(e.target.value); if (error) setError(""); }}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }} />
              <div className="connection-foot">
                <span className="connection-count" aria-live="polite">{introLeft <= 80 ? `${introLeft} left` : ""}</span>
                <button type="submit" className="connection-primary" disabled={!draft.trim() || !!busy}>{busy === "intro" ? "Sending…" : "Send intro"}</button>
              </div>
            </form>
          )}
          {!report && stage === "sent" && conn && (
            <div className="connection-stage">
              <div className="connection-row is-own"><p className="connection-bubble" dir="auto">{conn.intro}</p></div>
              <p className="connection-pending" role="status"><i aria-hidden="true" />Pending</p>
              <button type="button" className="connection-secondary" disabled={!!busy} onClick={() => void act("withdraw")}>{busy === "withdraw" ? "Withdrawing…" : "Withdraw"}</button>
            </div>
          )}
          {!report && stage === "received" && conn && (
            <div className="connection-stage">
              <div className="connection-row is-peer"><Avatar name={peer} size={36} /><p className="connection-bubble" dir="auto">{conn.intro}</p></div>
              {confirmBar || <>
                <form className="connection-accept" onSubmit={e => { e.preventDefault(); void act("accept"); }}>
                  <button type="submit" className="connection-primary" disabled={!!busy}>{busy === "accept" ? "Accepting…" : "Accept"}</button>
                </form>
                <div className="connection-split">
                  <button type="button" className="connection-secondary" disabled={!!busy} onClick={() => void act("decline")}>{busy === "decline" ? "Declining…" : "Decline"}</button>
                  <button type="button" className="connection-secondary is-danger" disabled={!!busy} onClick={() => setConfirm("block")}>Block</button>
                </div>
                <button type="button" className="connection-report-link" disabled={!!busy} aria-label={`Report introduction from @${peer}`} onClick={e => openReport({ kind: "intro", text: conn.intro }, e.currentTarget)}>
                  <Flag size={14} aria-hidden="true" />Report
                </button>
              </>}
            </div>
          )}
          {stage === "chat" && conn && (
            <div className="connection-chat" hidden={!!report}>
              {!loaded ? (
                <div className="connection-state" role={loadError ? "alert" : "status"}>
                  {loadError ? <><p>{loadError}</p><button type="button" className="connection-secondary" onClick={() => { setLoadError(""); setError(""); void loadLatest(conn.id); }}>Try again</button></>
                    : <><span className="hacx-feed-spinner" aria-hidden="true" /><span>Loading messages…</span></>}
                </div>
              ) : <>
                <div ref={logRef} className="connection-log" role="log" aria-label={`Chat with @${peer}`} tabIndex={0} onScroll={e => {
                  const log = e.currentTarget, bottom = log.scrollHeight - log.clientHeight - log.scrollTop < 48;
                  stick.current = bottom; setAtBottom(bottom); if (bottom) { setMissed(false); markRead(conn); }
                }}>
                  {more && <div className="connection-older">{olderError
                    ? <><span role="alert">{olderError}</span><button type="button" onClick={() => void loadOlder()}>Try again</button></>
                    : <button type="button" disabled={olderBusy} onClick={() => void loadOlder()}>{olderBusy ? "Loading…" : "Show earlier"}</button>}</div>}
                  {!more && <div className={`connection-message ${conn.startedBy === owner ? "is-own" : "is-peer"}`}>
                    {conn.startedBy !== owner && <Avatar name={peer} size={28} />}
                    <div className="connection-message-body">
                      <p className="connection-bubble" dir="auto">{conn.intro}</p>
                      <span className="connection-intro-label">Introduction</span>
                    </div>
                    {conn.startedBy !== owner && (
                      <button type="button" className="connection-msg-report" aria-label={`Report introduction from @${peer}`} onClick={e => openReport({ kind: "intro", text: conn.intro }, e.currentTarget)}>
                        <Flag size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>}
                  {messages.map(message => {
                    const own = message.by === owner;
                    return (
                      <div key={message.id} className={`connection-message ${own ? "is-own" : "is-peer"}`}>
                        {!own && <Avatar name={peer} size={28} />}
                        <div className="connection-message-body">
                          <p className="connection-bubble" dir="auto">{message.text}</p>
                          <MessageTime at={message.at} />
                        </div>
                        {!own && (
                          <button type="button" className="connection-msg-report" aria-label={`Report message from @${peer}`} onClick={e => openReport({ kind: "message", id: message.id, text: message.text, at: message.at }, e.currentTarget)}>
                            <Flag size={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {outbox.map(item => (
                    <div key={item.requestId} className="connection-message is-own">
                      <div className="connection-message-body">
                        <p className={`connection-bubble${item.status === "sending" ? " is-sending" : ""}`} dir="auto">{item.text}</p>
                        {item.status === "failed" ? <span className="connection-failed" role="alert"><span>{item.error || "Not sent."}</span><button type="button" onClick={() => void deliver(item)}>Retry</button></span>
                          : item.status === "sending" && <span className="connection-meta">Sending…</span>}
                      </div>
                    </div>
                  ))}
                  {!confirm && !atBottom && (
                    <button type="button" className={`connection-jump${missed ? " is-new" : ""}`} aria-label={missed ? "New message — jump to latest" : "Jump to latest"}
                      onClick={() => { const log = logRef.current; if (log) { log.scrollTop = log.scrollHeight; log.focus({ preventScroll: true }); } stick.current = true; setAtBottom(true); setMissed(false); }}>
                      <ArrowDown size={16} aria-hidden="true" />{missed && <span>New</span>}
                    </button>
                  )}
                </div>
              </>}
              {confirmBar}
              {(loaded || (!!loadError && !!reply)) && (
                <form className="connection-compose" hidden={!!confirm} onSubmit={submitReply}>
                  <textarea ref={textareaRef} rows={1} value={reply} maxLength={MESSAGE_MAX} enterKeyHint="send" readOnly={!loaded} placeholder={`Message @${peer}`} aria-label={`Message @${peer}`}
                    onChange={e => { drafts.set(conn.id, e.target.value); setReply(e.target.value); growField(e.currentTarget); }} onKeyDown={onReplyKey} onFocus={reveal} />
                  {replyLeft <= 120 && <span className="connection-count">{replyLeft}</span>}
                  <button type="submit" className="connection-send" aria-label="Send message" disabled={!loaded || !reply.trim()}><ArrowUp size={20} aria-hidden="true" /></button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
