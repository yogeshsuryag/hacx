"use client";
import { HacxWordmark } from "@/components/hacx-mark";
import { HacxName } from "@/components/hacx-name";
import { draftKey, normalizeDraft } from "@/lib/drafts";
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  ArrowUpRight,
  FileText,
  Globe2,
  Link2,
  LoaderCircle,
  X,
} from "lucide-react";
import { plain } from "@/lib/hn";
import { Composer, api, stored, saveLocal, invalidatePublicReads } from "@/lib/client";
import { surfaceOriginFromFab } from "@/lib/motion";
import { normalizePublication } from "@/lib/publication-match";
import { restorePublicationAttempt, hasPublicationAttempt, publicationDraft } from "@/lib/publication-client";
import type { PublicationAttempt, PublicationResult } from "@/lib/publication-types";
import { useApp } from "@/components/app-context";
import { Avatar, Dialog } from "@/components/common";
import { capturePushRevision, reconcilePushIdentity } from "@/lib/push-client";
import { useVisualViewport } from "@/hooks/use-visual-viewport";

export function Login({
  close,
  onLogin,
}: {
  close: () => void;
  onLogin: (u: { id: string }) => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  // The keyboard arrives after focus, so reveal the field both on focus and on
  // the following visualViewport resize. "nearest" scrolls the short sheet the
  // minimum needed to keep the field and the Sign in button together.
  const revealFocusedField = useCallback(() => {
    const field = formRef.current?.querySelector<HTMLElement>("input:focus, button:focus");
    if (!field) return;
    requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
    window.setTimeout(() => field.scrollIntoView({ block: "nearest" }), 250);
  }, []);
  useVisualViewport(true, revealFocusedField);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const pushRevision = await capturePushRevision();
      const d = await api<{ user: { id: string } }>("/api/account", {
        action: "login",
        username: name.trim(),
        password,
      });
      setPassword("");
      await reconcilePushIdentity(d.user.id, pushRevision);
      await onLogin(d.user);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog close={close} label="Sign in to Hacx">
      <div className="login-content">
        <div className="brand">
          <HacxWordmark cap={28} />
        </div>
        <h2>Sign in with Hacker News</h2>
        <form
          ref={formRef}
          onSubmit={submit}
          onFocus={(event) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) revealFocusedField();
          }}
        >
          <label>
            Username
            <input
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your HN username"
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your HN password"
            />
          </label>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle size={17} className="spin" />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>
        <p className="privacy-note">
          Your credentials go to Hacker News. hacx does not store your password.
        </p>
        <div className="login-links">
          <a
            href="https://news.ycombinator.com/forgot"
            target="_blank"
            rel="noopener noreferrer"
          >
            Forgot password?
          </a>
          <a
            href="https://news.ycombinator.com/login"
            target="_blank"
            rel="noopener noreferrer"
          >
            Create an HN account
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
    </Dialog>
  );
}

type SavedDraft = { title: string; text: string; url: string; mode: "link" | "text" };

function savedDrafts(currentKey: string): SavedDraft[] {
  if (typeof window === "undefined") return [];
  const found: SavedDraft[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith("hacx-draft-") || key === currentKey) continue;
    const raw = stored<unknown>(key, null);
    const draft = normalizeDraft(raw);
    if (!draft.title.trim() && !draft.text.trim() && !draft.url.trim()) continue;
    const mode = raw && typeof raw === "object" && (raw as { mode?: unknown }).mode;
    found.push({ ...draft, mode: mode === "link" || mode === "text" ? mode : draft.url ? "link" : "text" });
  }
  return found;
}

function ComposerSurface({ inline, close, label, children }: { inline: boolean; close: () => void; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!inline) return;
    const viewport = window.visualViewport;
    const sync = () => {
      ref.current?.style.setProperty("--composer-viewport-height", `${viewport?.height || window.innerHeight}px`);
      ref.current?.style.setProperty("--composer-keyboard-inset", `${Math.max(0, window.innerHeight - (viewport?.height || window.innerHeight) - (viewport?.offsetTop || 0))}px`);
    };
    sync();
    viewport?.addEventListener("resize", sync);
    viewport?.addEventListener("scroll", sync);
    return () => { viewport?.removeEventListener("resize", sync); viewport?.removeEventListener("scroll", sync); };
  }, [inline]);
  return inline ? <div ref={ref} className="inline-composer">{children}</div>
    : <Dialog close={close} label={label} className="composer-dialog">{children}</Dialog>;
}

function normalizeComposerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const candidate = !/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && /^[^/\s?#]+\.[^/\s?#]+/.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) return "";
    return parsed.href;
  } catch {
    return "";
  }
}

export function Compose({
  config,
  close,
  inline = false,
}: {
  config: Composer;
  close: () => void;
  inline?: boolean;
}) {
  const { user, notice, published } = useApp();
  const { item, quote } = config,
    key = draftKey(user?.id || "guest", item?.id, quote);
  const [snapshot] = useState(() => stored<unknown>(key, null));
  const [initialAttempt] = useState(() => quote ? null : restorePublicationAttempt(snapshot, item?.id));
  const damaged = !quote && hasPublicationAttempt(snapshot) && !initialAttempt;
  const [needsReview, setNeedsReview] = useState(damaged);
  const [draft] = useState(() => {
    const saved = normalizeDraft(snapshot);
    if (!initialAttempt) return saved;
    const input = initialAttempt.input;
    return input.action === "reply" ? { ...saved, text: input.text }
      : { title: input.title, text: input.text || saved.text, url: input.url || saved.url };
  });
  const savedMode = snapshot && typeof snapshot === "object" ? (snapshot as { mode?: unknown }).mode : undefined;
  const [text, setText] = useState(draft.text),
    [title, setTitle] = useState(draft.title),
    [url, setUrl] = useState(draft.url),
    [mode, setMode] = useState<"link" | "text">(initialAttempt?.input.action === "submit" ? initialAttempt.input.url ? "link" : "text" : savedMode === "link" || savedMode === "text" ? savedMode : draft.url || !draft.text ? "link" : "text"),
    [attempt, setAttempt] = useState<PublicationAttempt | null>(initialAttempt),
    [restart, setRestart] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(damaged ? "This publication attempt could not be restored. Review Hacker News before starting another attempt." : initialAttempt ? "This draft has an unresolved publication attempt. Check its status before posting again." : ""),
    [confirmDiscard, setConfirmDiscard] = useState(false),
    [draftsAvailable, setDraftsAvailable] = useState(() => savedDrafts(key));
  const live = useRef(true), working = useRef(false), textareaRef = useRef<HTMLTextAreaElement>(null), titleRef = useRef<HTMLInputElement>(null), urlRef = useRef<HTMLInputElement>(null);
  const dragStart = useRef<{ y: number; x: number } | null>(null);
  const closeTimer = useRef<number | null>(null), closing = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    saveLocal(key, publicationDraft({ text, title, url, mode }, attempt, snapshot, needsReview));
    setDraftsAvailable(savedDrafts(key));
  }, [key, text, title, url, mode, attempt, snapshot, needsReview]);
  useEffect(() => {
    if (inline) return;
    const root = document.documentElement;
    const dialog = document.querySelector<HTMLElement>("dialog.composer-dialog");
    const fab = document.querySelector<HTMLElement>(".mobile-compose");
    // Compute both rects ONCE, here on open, and hand the FAB centre to CSS as
    // the composer's transform-origin. No layout read happens during the
    // animation. offset* is used for the surface: getBoundingClientRect() would
    // return the already-scaled sheet (the open keyframe starts at scale(.12)).
    const fabRect = fab?.getBoundingClientRect();
    const surface = dialog ? {
      left: dialog.offsetLeft,
      top: dialog.offsetTop,
      width: dialog.offsetWidth,
      height: dialog.offsetHeight,
    } : null;
    root.dataset.composer = "open";
    if (dialog && fabRect && surface) {
      const origin = surfaceOriginFromFab(fabRect, surface);
      dialog.style.setProperty("--fab-cx", `${origin.x}px`);
      dialog.style.setProperty("--fab-cy", `${origin.y}px`);
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dialog && !reduced) dialog.style.willChange = "transform, opacity";
    const release = (event: AnimationEvent) => { if (event.target === dialog && dialog) dialog.style.willChange = ""; };
    dialog?.addEventListener("animationend", release);
    return () => {
      delete root.dataset.composer;
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      dialog?.removeEventListener("animationend", release);
      if (dialog) dialog.style.willChange = "";
    };
  }, [inline]);
  const locked = busy || Boolean(attempt) || needsReview;
  const hasDraft = Boolean(text.trim() || title.trim() || url.trim());
  const finishClose = () => {
    if (closeTimer.current !== null) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
    close();
  };
  const animateClose = () => {
    if (inline || closing.current) return;
    closing.current = true;
    const root = document.documentElement;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      delete root.dataset.composer;
      close();
      return;
    }
    // Removing "open" springs the FAB back while the sheet slides down.
    root.dataset.composer = "closing";
    const dialog = document.querySelector<HTMLElement>("dialog.composer-dialog");
    if (dialog) dialog.style.willChange = "transform, opacity";
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== dialog || event.animationName !== "x-compose-sheet-out") return;
      dialog?.removeEventListener("animationend", onEnd);
      finishClose();
    };
    dialog?.addEventListener("animationend", onEnd);
    // 160ms reverse into the FAB; the timer is only a fallback for a missed
    // animationend (e.g. the tab was backgrounded mid-close).
    closeTimer.current = window.setTimeout(finishClose, 220);
  };
  const restoreDraft = () => {
    const saved = savedDrafts(key)[0];
    if (!saved) { setDraftsAvailable([]); return; }
    setTitle(saved.title); setUrl(saved.url); setText(saved.text); setMode(saved.mode);
    requestAnimationFrame(() => (saved.mode === "link" ? titleRef : textareaRef).current?.focus());
  };
  const requestClose = () => {
    if (hasDraft) { setConfirmDiscard(true); return; }
    animateClose();
  };
  async function submit(event?: React.FormEvent, checkOnly = false) {
    event?.preventDefault();
    if (working.current || needsReview) return;
    const hadAttempt = Boolean(attempt);
    let submittedUrl = url;
    working.current = true; setBusy(true); setError("");
    try {
      let location: string | undefined, existing = false, dead = false, deleted = false;
      if (quote) {
        await api("/api/social", { action: text.trim() ? "quote" : "repost", id: item!.id, text, owner: user?.id });
      } else {
        let current = attempt;
        if (!current) {
          if (checkOnly) return;
          if (item) {
            if (!text.trim()) { setError("Write a reply before posting."); textareaRef.current?.focus(); return; }
          } else {
            if (!title.trim()) { setError("Enter a title."); titleRef.current?.focus(); return; }
            if (mode === "link") {
              submittedUrl = normalizeComposerUrl(url);
              if (!submittedUrl) { setError("Enter a valid link starting with https:// or http://."); urlRef.current?.focus(); return; }
              if (submittedUrl !== url) setUrl(submittedUrl);
            }
          }
          const input = normalizePublication(item ? { action: "reply", id: item.id, text }
            : { action: "submit", title, url: mode === "link" ? submittedUrl : "", text: mode === "text" ? text : "" });
          current = { key: crypto.randomUUID(), input };
          setAttempt(current);
          // Save before sending so a closed window can reconcile without sending again.
          saveLocal(key, { text, title, url: submittedUrl, mode, attempt: current });
        }
        const result = await api<PublicationResult>("/api/account/publish", {
          key: current.key, input: current.input, owner: user?.id, check: Boolean(attempt) || checkOnly,
        });
        if (!live.current) return;
        if (result.status === "pending") { setError(result.error || "Publication is not confirmed yet. Your draft is saved."); return; }
        if (result.status === "not_sent") { setAttempt(null); saveLocal(key, { text, title, url: submittedUrl, mode }); setError(result.error || "No post was sent. Try again."); return; }
        if (!result.location || !["confirmed", "existing"].includes(result.status)) throw new Error("Unexpected publication status. Your draft is saved.");
        location = result.location; existing = result.status === "existing"; dead = Boolean(result.dead); deleted = Boolean(result.deleted);
      }
      if (!live.current) return;
      invalidatePublicReads(item?.id);
      const remaining = !item && !quote ? (mode === "link" && text.trim() ? { title, text, url: "", mode: "text" }
        : mode === "text" && submittedUrl.trim() ? { title, url: submittedUrl, text: "", mode: "link" } : null) : null;
      saveLocal(key, remaining);
      notice(quote ? text.trim() ? "Quote posted to Hacx" : "Reposted on Hacx"
        : deleted ? "Previously posted on HN; now deleted"
        : dead ? "HN received this post; it is marked dead"
        : existing ? "This link is already on Hacker News"
        : item ? "Reply confirmed on Hacker News" : "Post confirmed on Hacker News");
      close(); published(location, !quote ? item?.id : undefined);
    } catch (e) {
      const status = (e as { status?: number } | null)?.status;
      if (live.current) {
        if (!hadAttempt && status !== undefined && status < 500) {
          setAttempt(null);
          saveLocal(key, { text, title, url: submittedUrl, mode });
        }
        setError((e as Error).message);
      }
    }
    finally { working.current = false; if (live.current) setBusy(false); }
  }
  useEffect(() => {
    if (!attempt || busy || restart) return;
    const timer = setTimeout(() => void submit(undefined, true), 2500);
    return () => clearTimeout(timer);
  }, [attempt, busy, restart]);
  return (
    <>
    <ComposerSurface inline={inline} close={requestClose} label={quote ? "Quote post" : item ? "Write a reply" : "Create a post"}>
      <form className="composer" onSubmit={submit} noValidate>
        <div className="composer-heading" onPointerDown={event => { if (!inline && !(event.target as Element).closest("button, .composer-audience")) { dragStart.current = { y: event.clientY, x: event.clientX }; event.currentTarget.setPointerCapture(event.pointerId); } }} onPointerUp={event => {
          const start = dragStart.current; dragStart.current = null;
          if (start && event.clientY - start.y > 90 && Math.abs(event.clientX - start.x) < 60) requestClose();
        }}>
          {inline ? (
            <>
              {item ? <span className="replying-to">Replying to <HacxName username={item.by}>@{item.by || "unknown"}</HacxName></span> : <span>{quote ? "Quote post" : "Create post"}</span>}
              <button type="button" className="icon-button" aria-label="Close reply composer" onClick={requestClose}><X size={18} /></button>
            </>
          ) : (
            <>
              <span className="composer-heading-title">{quote ? "Quote" : item ? "Reply" : "New Post"}</span>
              <div className="composer-heading-actions">
                {draftsAvailable.length > 0 && <button type="button" className="composer-drafts" onClick={restoreDraft}>Drafts</button>}
                <span className="composer-audience"><Globe2 size={15} aria-hidden="true" /><span><span className="sr-only">Posting to </span>Hacker News</span></span>
                <button type="button" className="icon-button composer-x" aria-label="Close" onClick={requestClose}><X size={20} /></button>
              </div>
            </>
          )}
        </div>
        <div className="compose-body">
          <Avatar name={user?.id} />
          <div className="compose-inputs">
            {!item && (
              <>
                <input
                  ref={titleRef}
                  className="compose-title"
                  aria-label="Post title"
                  placeholder="What's happening?"
                  value={title}
                  readOnly={locked}
                  autoFocus
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
                {mode === "link" ? <input
                  ref={urlRef}
                  aria-label="Article URL"
                  type="url"
                  placeholder="https://"
                  readOnly={locked}
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                /> : null}
              </>
            )}
            {(item || mode === "text") && <textarea
              ref={textareaRef}
              readOnly={locked}
              aria-label={item ? "Your reply" : "Post text"}
              placeholder={
                quote
                  ? "What’s your take?"
                  : item
                    ? "Post your reply"
                    : "Post text"
              }
              value={text}
              maxLength={quote ? 5000 : 10000}
              onChange={(e) => setText(e.target.value)}
              required={Boolean(item && !quote)}
              autoFocus={Boolean(item)}
            />}
            {item && (
              <div className="quoted-post">
                <strong><HacxName username={item.by} /></strong>
                <p>{plain(item.title || item.text).slice(0, 260)}</p>
              </div>
            )}
          </div>
        </div>
        {confirmDiscard && <div className="composer-sheet-scrim"><div className="composer-action-sheet" role="group" aria-label="Discard draft confirmation">
          <button className="composer-delete" type="button" aria-label="Discard" onClick={() => { saveLocal(key, null); setConfirmDiscard(false); animateClose(); }}>Delete</button>
          <button type="button" onClick={() => { setConfirmDiscard(false); animateClose(); }}>Save draft</button>
          <button type="button" onClick={() => { setConfirmDiscard(false); requestAnimationFrame(() => textareaRef.current?.focus()); }}>Cancel</button>
        </div></div>}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {(attempt || needsReview) && <div className="publication-actions"><button className="outline" type="button" disabled={busy} onClick={() => setRestart(true)}>Start another attempt</button></div>}
        {!inline && <div className="composer-toolbar" aria-label="Post tools">
          <div className="composer-tools">
            {!item && <>
              <button
                type="button"
                className={`composer-tool${mode === "link" ? " is-active" : ""}`}
                disabled={locked}
                aria-pressed={mode === "link"}
                onClick={() => {
                  setMode("link");
                  setError("");
                  requestAnimationFrame(() => urlRef.current?.focus());
                }}
              >
                <Link2 size={16} aria-hidden="true" />
                <span>Link</span>
              </button>
              <button
                type="button"
                className={`composer-tool${mode === "text" ? " is-active" : ""}`}
                disabled={locked}
                aria-pressed={mode === "text"}
                onClick={() => {
                  setMode("text");
                  setError("");
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
              >
                <FileText size={16} aria-hidden="true" />
                <span>Text</span>
              </button>
            </>}
          </div>
          <div className="composer-tools-tail">
            {!item && <span className="composer-counter" aria-label={`${title.length} of 80 title characters`}><span>{80 - title.length}</span></span>}
            <button
              className="primary composer-post"
              type="submit"
              disabled={
                busy || needsReview ||
                (!attempt && !item && (!title.trim() || (mode === "link" && !url.trim()))) ||
                (!attempt && Boolean(item && !quote) && !text.trim())
              }
            >
              {busy ? <LoaderCircle size={17} className="spin" /> : attempt ? "Check status" : "Post"}
            </button>
          </div>
        </div>}
        {inline && <div className="composer-bottom">
          {item || mode === "text" ? <small>
            {text.length.toLocaleString()} / {quote ? "5,000" : "10,000"}
          </small> : <span />}
          <button
            className="primary"
            disabled={
              busy || needsReview ||
              (!attempt && !item && (!title.trim() || (mode === "link" && !url.trim()))) ||
              (!attempt && Boolean(item && !quote) && !text.trim())
            }
          >
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : attempt ? (
              "Check status"
            ) : quote ? (
              text.trim() ? (
                "Post quote"
              ) : (
                "Repost"
              )
            ) : item ? (
              "Reply"
            ) : (
              "Post"
            )}
          </button>
        </div>}
      </form>
    </ComposerSurface>
    {restart && <Dialog label="Start another publication attempt" close={() => setRestart(false)}>
      <div className="author-confirm">
        <h2>Post again?</h2>
        <p>The previous attempt may already be on Hacker News. Posting again can create a duplicate.</p>
        <a className="outline" href={`https://news.ycombinator.com/threads?id=${encodeURIComponent(user?.id || "")}`} target="_blank" rel="noopener noreferrer">Review Hacker News<ArrowUpRight size={14} /></a>
        <div className="author-confirm-actions">
          <button className="outline" disabled={busy} onClick={() => setRestart(false)}>Keep checking</button>
          <button className="primary" disabled={busy} onClick={() => { setAttempt(null); setNeedsReview(false); setError(""); setRestart(false); }}>New attempt</button>
        </div>
      </div>
    </Dialog>}
    </>
  );
}
