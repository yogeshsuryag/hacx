"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowBigUp,
  BookOpen,
  ExternalLink,
  Link2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Share2,
  X,
} from "lucide-react";
import { api, read } from "@/lib/client";
import { domain, plain, safeUrl, type Item } from "@/lib/hn";
import { useApp } from "@/components/app-context";
import { ArticleView } from "@/components/reader";

export type WebSheetState = { id: number; item: Item; opener?: HTMLElement | null };
type FrameInfo = { url?: string; finalUrl?: string; frameable?: boolean; reason?: string; error?: string };

type Drag = { id: number; y: number; dy: number; moved: boolean; samples: { y: number; t: number }[] };

export function WebSheet({
  state,
  close,
  openPost,
}: {
  state: WebSheetState;
  close: () => void;
  openPost: (id: number) => void;
}) {
  const { notice } = useApp();
  const [frame, setFrame] = useState<FrameInfo>();
  const [item, setItem] = useState<Item>(state.item);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [useReader, setUseReader] = useState(false);
  const [readerError, setReaderError] = useState("");
  const [menu, setMenu] = useState(false);
  const [closing, setClosing] = useState(false);
  // Set when a drag dismisses the sheet: the exit continues from the finger.
  const [flingMs, setFlingMs] = useState<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const closingRef = useRef(false);

  const source = safeUrl(item.url) || "";
  const site = domain(source);
  const target = frame?.finalUrl || frame?.url || source;
  const secure = /^https:/i.test(target);
  const title = plain(item.title || site);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const readerMode = !!frame && (!frame.frameable || useReader);
  const progress = frame ? (frame.frameable && !readerMode ? (loaded ? "done" : "loading") : "done") : "loading";

  // Exit timings mirror app/web-sheet.css: --dur-sheet-out (180ms) for a tap
  // or Escape, the fling's remaining distance for a drag, the 120ms
  // rm-fade-out when reduced motion is on.
  const requestClose = useCallback((flingMs?: number) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(close, reduced ? 120 : flingMs ?? 180);
  }, [close]);

  // The sheet is an overlay: lock the background scroller and restore it on
  // unmount without touching window.scrollY, so the feed returns to the exact
  // row the reader left.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.classList.add("web-sheet-open");
    closeRef.current?.focus({ preventScroll: true });
    const opener = state.opener;
    return () => {
      document.body.style.overflow = previous;
      document.documentElement.classList.remove("web-sheet-open");
      opener?.focus?.({ preventScroll: true });
    };
  }, [state.opener]);

  useEffect(() => {
    let active = true;
    setFrame(undefined);
    setLoaded(false);
    setTimedOut(false);
    setUseReader(false);
    setReaderError("");
    void api<FrameInfo>(`/api/frame?id=${state.id}`)
      .then(value => { if (active) setFrame(value); })
      .catch(reason => { if (active) setFrame({ error: reason instanceof Error ? reason.message : "This page could not be checked." }); });
    void read<{ item?: Item }>(`/api/hn?action=item&id=${state.id}`)
      .then(value => { if (active && value.item) setItem(value.item); })
      .catch(() => {});
    return () => { active = false; };
  }, [state.id]);

  useEffect(() => {
    if (!frame?.frameable || !frame.finalUrl || loaded || useReader) return;
    const timer = window.setTimeout(() => setTimedOut(true), 10000);
    return () => window.clearTimeout(timer);
  }, [frame, loaded, useReader]);

  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [menu]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (menu) setMenu(false);
        else requestClose();
        return;
      }
      if (event.key !== "Tab") return;
      const root = sheetRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), iframe, [tabindex]:not([tabindex='-1'])"))
        .filter(element => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [menu, requestClose]);

  const onTopPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !window.matchMedia("(max-width: 600px)").matches) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    drag.current = { id: event.pointerId, y: event.clientY, dy: 0, moved: false, samples: [{ y: event.clientY, t: event.timeStamp }] };
  };
  const onTopPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current, sheet = sheetRef.current;
    if (!state || state.id !== event.pointerId || !sheet) return;
    state.samples.push({ y: event.clientY, t: event.timeStamp });
    while (state.samples.length > 1 && event.timeStamp - state.samples[0].t > 100) state.samples.shift();
    const raw = event.clientY - state.y;
    state.dy = raw >= 0 ? raw : Math.max(-24, raw * 0.2);
    if (Math.abs(raw) > 4) {
      if (!state.moved) { state.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
      sheet.classList.add("is-dragging");
      sheet.style.transform = `translateY(${state.dy}px)`;
    }
  };
  const onTopPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    const sheet = sheetRef.current;
    const last = state.samples[state.samples.length - 1];
    const velocity = state.samples.length >= 2
      ? (last.y - state.samples[0].y) / Math.max(1, last.t - state.samples[0].t)
      : 0;
    const dismiss = state.dy > 120 || velocity > 0.11;
    if (dismiss && state.moved && sheet) {
      // Carry on from where the finger let go at the flick's speed (clamped
      // to 120-240ms) instead of snapping back to the top and replaying the
      // exit from zero.
      const remaining = Math.max(0, sheet.offsetHeight - state.dy);
      const flingMs = Math.round(Math.min(240, Math.max(120, remaining / Math.max(velocity, 1.5))));
      setFlingMs(flingMs);
      requestClose(flingMs);
      return;
    }
    // Under the threshold: release springs back on the .web-sheet transition.
    if (state.moved) { sheet?.classList.remove("is-dragging"); if (sheet) sheet.style.transform = ""; }
    if (dismiss) requestClose();
  };

  const copyLink = async () => {
    setMenu(false);
    try { await navigator.clipboard.writeText(target); notice("Link copied"); }
    catch { notice("Could not copy the link"); }
  };
  const share = async () => {
    setMenu(false);
    try { await navigator.share?.({ title, url: target }); }
    catch { /* A dismissed share sheet is not an error. */ }
  };
  const showReader = () => { setUseReader(true); setTimedOut(false); };

  const iframe = frame?.frameable && frame.finalUrl && !readerMode && !(timedOut && !loaded);
  const offer = timedOut && !loaded && !readerMode;

  return createPortal(<div className="web-sheet-layer">
    <div className={`web-sheet-backdrop${closing ? " is-closing" : ""}`} aria-hidden="true" onClick={() => requestClose()} />
    <section
      ref={sheetRef}
      className={`web-sheet${flingMs !== null ? " is-flung" : closing ? " is-closing" : ""}`}
      style={flingMs !== null ? ({ "--web-fling-ms": `${flingMs}ms` } as CSSProperties) : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="In-app browser"
    >
      <div
        className="web-topbar"
        onPointerDown={onTopPointerDown}
        onPointerMove={onTopPointerMove}
        onPointerUp={onTopPointerUp}
        onPointerCancel={onTopPointerUp}
      >
        <button ref={closeRef} className="icon-button" aria-label="Close browser" onClick={() => requestClose()}><X size={22} /></button>
        <div className="web-title">
          <span className="web-domain">{secure && <Lock size={12} aria-label="Secure" />}{site || "Hacx"}</span>
          <span className="web-page-title">{title}</span>
        </div>
        <div className="web-menu-wrap" ref={menuRef}>
          <button className="icon-button" aria-label="More options" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(value => !value)}><MoreHorizontal size={21} /></button>
          {menu && <div className="web-menu" role="menu" aria-label="Browser options">
            <a role="menuitem" href={target} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}><ExternalLink size={16} />Open in browser</a>
            <button role="menuitem" onClick={() => void copyLink()}><Link2 size={16} />Copy link</button>
            {canShare && <button role="menuitem" onClick={() => void share()}><Share2 size={16} />Share</button>}
          </div>}
        </div>
      </div>
      <div className="web-progress" data-progress={progress} aria-hidden="true"><span /></div>
      <div className="web-content">
        {iframe ? <iframe
          key={frame.finalUrl}
          title={title}
          src={frame.finalUrl}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          className={loaded ? "is-loaded" : undefined}
          onLoad={() => setLoaded(true)}
        /> : readerMode ? <>
          <ArticleView id={state.id} onError={setReaderError} />
          <div className="web-fallback">
            <a className="web-open-browser" href={target} target="_blank" rel="noopener noreferrer">Open in browser <ExternalLink size={16} /></a>
            {readerError && <p className="web-reader-note">{readerError}</p>}
          </div>
        </> : offer ? <div className="web-offer">
          <BookOpen size={26} />
          <p>This page is taking too long to load.</p>
          <button className="web-open-browser" onClick={showReader}>Read in Hacx</button>
          <a className="web-text-link" href={target} target="_blank" rel="noopener noreferrer">Open in browser <ExternalLink size={14} /></a>
        </div> : <div className="web-loading" aria-label="Loading page" />}
      </div>
      <div className="web-bottombar">
        <button className="web-discussion" onClick={() => openPost(state.id)}>
          <MessageCircle size={18} />
          <span>{item.descendants ?? item.kids?.length ?? 0}</span>
          <span className="web-discussion-dot">·</span>
          <ArrowBigUp size={17} />
          <span>{item.score ?? 0}</span>
          <span className="web-discussion-label">HN discussion</span>
        </button>
      </div>
    </section>
  </div>, document.body);
}
