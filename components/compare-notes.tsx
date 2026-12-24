"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Copy, LockKeyhole, MessagesSquare } from "lucide-react";
import { api, viewURL } from "@/lib/client";
import { MAX_TURNS, NOTE_LENGTH, type NotePair, type NoteSummary } from "@/lib/note-exchanges";
import { useApp } from "@/components/app-context";
import { Avatar, Dialog } from "@/components/common";

const endpoint = "/api/social/notes";
type Story = { story: number; title: string };
type Action = "join" | "reply" | "leave" | "block";
type PairResult = { pair: NotePair | null };

export function CompareNotes({ story, title }: Story) {
  const { openNotes } = useApp();
  return <button type="button" className="notes-open" aria-haspopup="dialog" disabled={!openNotes}
    onClick={event => openNotes?.(story, title, event.currentTarget)}>
    <MessagesSquare size={17} aria-hidden="true" />Compare notes
  </button>;
}

export function Exchange({ owner, story, title, close }: Story & { owner?: string; close: () => void }) {
  const { login, nav } = useApp();
  const [pair, setPair] = useState<NotePair | null>();
  // Bind unsent text to the exchange it was written for. A partner leaving
  // must never turn a private reply into a new waiting note.
  const [input, setInput] = useState<{ id?: string; text: string }>({ text: "" });
  const draft = input.id === pair?.id ? input.text : "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<"leave" | "block">();
  const request = useRef(0);
  const history = useRef<HTMLDivElement>(null);
  const refresh = useCallback(() => {
    if (!owner) return;
    const token = ++request.current;
    void api<PairResult>(`${endpoint}?owner=${encodeURIComponent(owner)}&story=${story}`, undefined, true)
      .then(result => {
        if (token !== request.current) return;
        setPair(result.pair);
        setError("");
      })
      .catch(reason => {
        if (token !== request.current) return;
        if (reason.status === 401) setPair(undefined);
        setError(reason.message);
      });
  }, [owner, story]);

  useEffect(() => {
    refresh();
    return () => { request.current = 0; };
  }, [refresh]);
  useEffect(() => {
    window.addEventListener("popstate", close, true);
    return () => window.removeEventListener("popstate", close, true);
  }, [close]);
  useEffect(() => {
    if (!pair || busy || confirm || error) return;
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [refresh, pair, busy, confirm, error]);
  useLayoutEffect(() => {
    if (history.current && pair?.replies.length) history.current.scrollTop = history.current.scrollHeight;
  }, [pair?.replies.length]);

  async function send(action: Action) {
    if (busy || !owner) return;
    const token = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await api<PairResult>(endpoint, {
        owner, story, action, id: pair?.id, version: pair?.version,
        text: action === "join" || action === "reply" ? draft.trim() : undefined,
      }, true);
      window.dispatchEvent(new Event("hacx-notes-changed"));
      if (token !== request.current) return;
      if (!result.pair) { close(); return; }
      setPair(result.pair);
      setInput({ text: "" });
    } catch (reason) {
      if (token === request.current) {
        if ((reason as { status?: number }).status === 401) setPair(undefined);
        setError((reason as Error).message);
      }
    } finally {
      if (token === request.current) { setBusy(false); setConfirm(undefined); }
    }
  }
  async function copyStory() {
    try {
      const url = location.origin + viewURL({ screen: "post", id: story });
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch { setError("Couldn’t copy the story link. Check clipboard access."); }
  }

  const peer = pair?.peer;
  const ending = confirm === "block" ? `Block @${peer}?` : peer ? "Leave this exchange?" : "Withdraw your note?";
  const full = !!pair && pair.replies.length >= MAX_TURNS;
  const canReply = peer && !full && pair.lastBy !== owner;
  const prompt = peer ? `Reply to @${peer}` : "What stayed with you?";
  return (
    <Dialog label="Compare notes" close={close} className="notes-dialog">
      <header className="notes-heading"><h2>Compare notes</h2><LockKeyhole size={16} aria-label="Private" /></header>
      <p className="notes-story">{pair?.title || title}</p>
      {(!owner || pair === null) && <>
        <p className="notes-intro">Trade a private note with one reader of this story. You’ll see each other’s notes and HN names after you both write.</p>
        {!owner && <button className="notes-submit" onClick={() => { close(); login(); }}>Sign in with Hacker News</button>}
      </>}
      {owner && pair === undefined && !error && <div className="notes-loading" role="status">Checking notes…</div>}
      {pair && !confirm && <>
        <div ref={history} className="notes-history" role="log" aria-label="Your exchange" tabIndex={0}>
          <div className="notes-entry">
            <strong>You</strong>
            <p dir="auto">{pair.mine}</p>
          </div>
          {peer && <div className="notes-entry notes-peer">
            <button onClick={() => { close(); nav({ screen: "profile", name: peer }); }}>
              <Avatar name={peer} size={24} />@{peer}<ArrowUpRight size={15} aria-hidden="true" />
            </button>
            <p dir="auto">{pair.theirs}</p>
          </div>}
          {pair.replies.map((reply, i) =>
            <div className="notes-entry notes-turn" key={i}>
              <strong>{reply.by === owner ? "You" : "@" + reply.by}</strong>
              <p dir="auto">{reply.text}</p>
            </div>
          )}
        </div>
        {!peer ? <div className="notes-waiting" role="status">
          <strong>Waiting for another reader</strong>
          <p>Return here from Notifications.</p>
        </div> : !canReply && <p className="notes-status" role="status">
          {full ? "Exchange complete" : `It’s @${peer}’s turn`}
        </p>}
      </>}
      {error && <div className="notes-error" role="alert">
        <span>{error}</span><button disabled={busy} onClick={() => void refresh()}>Refresh</button>
      </div>}
      {owner && !confirm && (pair === null || canReply) &&
        <form className="notes-compose" onSubmit={e => { e.preventDefault(); void send(pair ? "reply" : "join"); }}>
          <textarea rows={pair ? 2 : 4} placeholder={prompt} aria-label={prompt} maxLength={NOTE_LENGTH}
            value={draft} readOnly={busy} onChange={e => setInput({ id: pair?.id, text: e.target.value })} />
          <div className="notes-send">
            <span>{draft.length > NOTE_LENGTH - 80 && `${NOTE_LENGTH - draft.length} left`}</span>
            <button className="notes-submit" disabled={!draft.trim() || busy} type="submit">
              {busy ? "Sending…" : pair ? "Reply" : "Exchange note"}
            </button>
          </div>
        </form>}
      {pair && (confirm ? <div className="notes-confirm">
        <h3>{ending}</h3>
        <p>{confirm === "block"
          ? "All your exchanges with this reader will be deleted for both of you. You won’t be paired again."
          : peer ? "All notes in this exchange will be deleted for both of you." : "Your note will be deleted before anyone sees it."}</p>
        <div className="notes-actions">
          <button disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</button>
          <button disabled={busy} className="notes-danger" onClick={() => void send(confirm)}>
            {confirm === "block" ? "Block reader" : peer ? "Leave exchange" : "Withdraw note"}
          </button>
        </div>
      </div> : <div className="notes-actions">
        {peer ? <button disabled={busy} onClick={() => setConfirm("block")}>Block reader</button> :
          <button onClick={copyStory}><Copy size={15} aria-hidden="true" />{copied ? "Link copied" : "Copy story link"}</button>}
        <button disabled={busy} onClick={() => setConfirm("leave")}>{peer ? "Leave exchange" : "Withdraw note"}</button>
      </div>)}
    </Dialog>
  );
}

export function NoteInbox({ owner, active }: { owner: string; active: boolean }) {
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const { openNotes } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!active) return;
    let current = true;
    let sequence = 0;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      const token = ++sequence;
      void api<{ notes: NoteSummary[] }>(`${endpoint}?owner=${encodeURIComponent(owner)}`, undefined, true)
        .then(data => { if (current && sequence === token) { setNotes(data.notes); setError(""); } })
        .catch(reason => {
          if (!current || sequence !== token) return;
          if (reason.status === 401) setNotes([]);
          setError(reason.message);
        });
    };
    load();
    window.addEventListener("hacx-notes-changed", load);
    window.addEventListener("hacx-refresh-feed", load);
    document.addEventListener("visibilitychange", load);
    const timer = window.setInterval(load, 30000);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("hacx-notes-changed", load);
      window.removeEventListener("hacx-refresh-feed", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [active, owner, refresh]);
  if (!notes.length && !error) return null;
  return <section className="notes-inbox" aria-label="Compare notes">
    <h2>Compare notes</h2>
    {error && <div className="notes-error" role="alert"><span>{error}</span><button onClick={() => setRefresh(n => n + 1)}>Retry</button></div>}
    {notes.slice(0, expanded ? notes.length : 3).map(note => <button className="notes-row" key={note.id} aria-haspopup="dialog" onClick={event => openNotes?.(note.story, note.title, event.currentTarget)}>
      {note.peer ? <Avatar name={note.peer} size={36} /> : <MessagesSquare size={22} aria-hidden="true" />}
      <span>
        <strong>{note.title}</strong>
        <span>{note.peer ? `@${note.peer} · ${note.version > MAX_TURNS ? "Complete" : !note.lastBy ? "Notes exchanged" : note.lastBy === owner ? "Waiting for a reply" : "Your turn"}` : "Waiting for another reader"}</span>
      </span>
      <ChevronRight size={17} aria-hidden="true" />
    </button>)}
    {notes.length > 3 && <button className="notes-more" onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : `All ${notes.length} exchanges`}</button>}
  </section>;
}
