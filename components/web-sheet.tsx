"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowBigUp,
  BookOpen,
  Bookmark,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Lock,
  MessageCircle,
  Share,
  Share2,
  X,
} from "lucide-react";
import { api, read } from "@/lib/client";
import { domain, plain, safeUrl, type Item } from "@/lib/hn";
import { useApp } from "@/components/app-context";
import { ArticleView } from "@/components/reader";
import { Avatar } from "@/components/common";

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
  const { notice, saved, bookmark } = useApp();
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
  const contentRef = useRef<HTMLDivElement>(null);
  // X: the pill and post overlay slide off on scroll down, back on scroll up.
  const [chromeHidden, setChromeHidden] = useState(false);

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

  // Drag down anywhere the page lets us see the finger (the floating chrome,
  // or the reader text once it is scrolled to the top; a cross-origin iframe
  // keeps its own touches): the sheet follows, scales down slightly, rounds its
  // top corners and the backdrop fades; release past the threshold flings it
  // off the bottom from where the finger let go.
  const dragTo = (dy: number) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const progress = Math.min(1, Math.max(0, dy) / Math.max(1, sheet.offsetHeight));
    sheet.classList.add("is-dragging");
    sheet.style.transform = `translateY(${dy}px) scale(${(1 - progress * 0.12).toFixed(4)})`;
    sheet.style.borderRadius = `${Math.round(Math.min(1, progress * 6) * 16)}px ${Math.round(Math.min(1, progress * 6) * 16)}px 0 0`;
    sheet.parentElement?.style.setProperty("--web-drag", progress.toFixed(3));
  };
  const resetDrag = () => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.classList.remove("is-dragging");
    sheet.style.transform = "";
    sheet.style.borderRadius = "";
    sheet.parentElement?.style.removeProperty("--web-drag");
  };
  const startDrag = (id: number, y: number, t: number) => {
    drag.current = { id, y, dy: 0, moved: false, samples: [{ y, t }] };
  };
  const moveDrag = (id: number, y: number, t: number) => {
    const state = drag.current;
    if (!state || state.id !== id) return false;
    state.samples.push({ y, t });
    while (state.samples.length > 1 && t - state.samples[0].t > 100) state.samples.shift();
    const raw = y - state.y;
    state.dy = raw >= 0 ? raw : Math.max(-24, raw * 0.2);
    if (Math.abs(raw) > 4) { state.moved = true; dragTo(state.dy); }
    return state.moved;
  };
  const endDrag = (id: number) => {
    const state = drag.current;
    if (!state || state.id !== id) return;
    drag.current = null;
    const sheet = sheetRef.current;
    const last = state.samples[state.samples.length - 1];
    const velocity = state.samples.length >= 2
      ? (last.y - state.samples[0].y) / Math.max(1, last.t - state.samples[0].t)
      : 0;
    const dismiss = state.moved && (state.dy > 120 || velocity > 0.11);
    if (dismiss && sheet) {
      const remaining = Math.max(0, sheet.offsetHeight - state.dy);
      const flingMs = Math.round(Math.min(240, Math.max(120, remaining / Math.max(velocity, 1.5))));
      setFlingMs(flingMs);
      requestClose(flingMs);
      return;
    }
    if (state.moved) resetDrag();
  };
  const onChromePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !window.matchMedia("(max-width: 600px)").matches) return;
    if ((event.target as Element).closest("button, a, [role=menu]")) return;
    startDrag(event.pointerId, event.clientY, event.timeStamp);
  };
  const onChromePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const wasMoved = drag.current?.moved;
    if (moveDrag(event.pointerId, event.clientY, event.timeStamp) && !wasMoved) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onChromePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => endDrag(event.pointerId);

  // Reader text: native scroll, until it is at the top and the finger pulls
  // down; then the same drag takes over (non-passive so the page does not
  // rubber-band underneath).
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    let startY = 0, owned = false, lastTop = content.scrollTop;
    const start = (event: TouchEvent) => { startY = event.touches[0].clientY; owned = false; };
    const move = (event: TouchEvent) => {
      const y = event.touches[0].clientY;
      if (!owned && content.scrollTop <= 0 && y - startY > 6) { owned = true; startDrag(-1, startY, event.timeStamp); }
      if (owned) { event.preventDefault(); moveDrag(-1, y, event.timeStamp); }
    };
    const end = () => { if (owned) endDrag(-1); owned = false; };
    const scroll = () => {
      const top = content.scrollTop;
      if (top <= 8) setChromeHidden(false);
      else if (top > lastTop + 6) setChromeHidden(true);
      else if (top < lastTop - 6) setChromeHidden(false);
      lastTop = top;
    };
    content.addEventListener("touchstart", start, { passive: true });
    content.addEventListener("touchmove", move, { passive: false });
    content.addEventListener("touchend", end, { passive: true });
    content.addEventListener("touchcancel", end, { passive: true });
    content.addEventListener("scroll", scroll, { passive: true });
    return () => {
      content.removeEventListener("touchstart", start);
      content.removeEventListener("touchmove", move);
      content.removeEventListener("touchend", end);
      content.removeEventListener("touchcancel", end);
      content.removeEventListener("scroll", scroll);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const toggleReader = () => { if (readerMode && frame?.frameable) setUseReader(false); else showReader(); setChromeHidden(false); };
  const isSaved = saved.some(entry => entry.kind === "bookmark" && entry.target === String(item.id));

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
      {/* No top bar (X): the page runs under the status bar. */}
      <div className="web-content" ref={contentRef}>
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
          {!frame?.frameable && <div className="web-fallback">
            <a className="web-open-browser" href={target} target="_blank" rel="noopener noreferrer">Open in browser <ExternalLink size={16} /></a>
            {readerError && <p className="web-reader-note">{readerError}</p>}
          </div>}
        </> : offer ? <div className="web-offer">
          <BookOpen size={26} />
          <p>This page is taking too long to load.</p>
          <button className="web-open-browser" onClick={showReader}>Read in Hacx</button>
          <a className="web-text-link" href={target} target="_blank" rel="noopener noreferrer">Open in browser <ExternalLink size={14} /></a>
        </div> : null}
        {(!frame || (iframe && !loaded)) && <div className="web-loading" aria-label="Loading page"><span className="hacx-feed-spinner" aria-hidden="true" /></div>}
      </div>
      {/* r21: a page in the iframe keeps its own touches, so a thin strip
          along the top edge always takes the drag-to-dismiss (X's sheet). */}
      <div
        className="web-grab"
        aria-hidden="true"
        onPointerDown={onChromePointerDown}
        onPointerMove={onChromePointerMove}
        onPointerUp={onChromePointerUp}
        onPointerCancel={onChromePointerUp}
      />
      <div
        className={`web-chrome${chromeHidden ? " is-hidden" : ""}`}
        onPointerDown={onChromePointerDown}
        onPointerMove={onChromePointerMove}
        onPointerUp={onChromePointerUp}
        onPointerCancel={onChromePointerUp}
      >
        <div className="web-pill">
          <div className="web-progress" data-progress={progress} aria-hidden="true"><span /></div>
          <button ref={closeRef} className="web-pill-button" aria-label="Close browser" onClick={() => requestClose()}><X size={20} /></button>
          <span className="web-address">{secure ? <Lock size={13} aria-label="Secure" /> : <Globe size={13} aria-hidden="true" />}<span className="web-domain">{site || "Hacx"}</span></span>
          <button className={`web-pill-button${readerMode ? " is-active" : ""}`} aria-label="Reader view" aria-pressed={readerMode} onClick={toggleReader}><FileText size={19} /></button>
          <div className="web-menu-wrap" ref={menuRef}>
            <button className="web-pill-button" aria-label="Share or open in browser" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(value => !value)}><Share size={19} /></button>
            {menu && <div className="web-menu" role="menu" aria-label="Browser options">
              <a role="menuitem" href={target} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)}><ExternalLink size={16} />Open in browser</a>
              <button role="menuitem" onClick={() => void copyLink()}><Link2 size={16} />Copy link</button>
              {canShare && <button role="menuitem" onClick={() => void share()}><Share2 size={16} />Share</button>}
            </div>}
          </div>
        </div>
        <div className="web-post">
          <div className="web-post-head">
            <Avatar name={item.by || "hn"} size={36} />
            <span className="web-post-author"><strong>{item.by || "Hacker News"}</strong><span>@{item.by || "hn"}</span></span>
            <button className="web-post-pill" onClick={() => openPost(state.id)}>Discuss</button>
          </div>
          <p className="web-post-text">{title}</p>
          <div className="web-post-actions">
            <button className="web-discussion" aria-label="HN discussion" onClick={() => openPost(state.id)}><MessageCircle size={17} /><span>{item.descendants ?? item.kids?.length ?? 0}</span></button>
            <span className="web-post-stat"><ArrowBigUp size={18} /><span>{item.score ?? 0}</span></span>
            <button className={`web-post-stat${isSaved ? " is-active" : ""}`} aria-label={isSaved ? "Remove bookmark" : "Bookmark"} aria-pressed={isSaved} onClick={() => bookmark(item)}><Bookmark size={17} /></button>
          </div>
        </div>
      </div>
    </section>
  </div>, document.body);
}
