"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { api, prefetchDiscussion, read, type BriefItemResponse } from "@/lib/client";
import { domain, plain, safeUrl, type Item } from "@/lib/hn";
import { BrowserIsland } from "@/components/browser-island";
import { PostSheet, type PostPeek } from "@/components/post-sheet";

export type WebSheetState = { id: number; item: Item; opener?: HTMLElement | null };
type FrameInfo = { url?: string; finalUrl?: string; frameable?: boolean; reason?: string; kind?: "html" | "image" | "other"; error?: string };
type ContentState = {
  id: number;
  frame?: FrameInfo;
  item?: Item;
  loaded: boolean;
  proxyTarget: string;
  proxyFailed: boolean;
  timedOut: boolean;
};

const TERMINAL_REASONS = new Set(["unavailable", "challenge", "non-html", "blocked"]);
const EMPTY_CONTENT: Omit<ContentState, "id"> = { loaded: false, proxyTarget: "", proxyFailed: false, timedOut: false };

type Drag = { id: number; y: number; dy: number; moved: boolean; samples: { y: number; t: number }[] };

const DIRECT_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";
const PROXY_SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";

export function WebSheet({
  state,
  close,
}: {
  state: WebSheetState;
  close: () => void;
}) {
  const [content, setContent] = useState<ContentState>(() => ({ id: state.id, ...EMPTY_CONTENT }));
  const current = content.id === state.id ? content : EMPTY_CONTENT;
  const { frame, loaded, proxyTarget, proxyFailed, timedOut } = current;
  const item = current.item ?? state.item;
  const [reloadKey, setReloadKey] = useState(0);
  const [islandHidden, setIslandHidden] = useState(false);
  const [peek, setPeek] = useState<PostPeek>("expanded");
  const [progress, setProgress] = useState(0);
  const [peekHeight, setPeekHeight] = useState(220);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const hideTimer = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);
  const patchContent = useCallback((id: number, patch: Partial<Omit<ContentState, "id">>) => {
    setContent(prev => {
      const base = prev.id === id ? prev : { id, ...EMPTY_CONTENT };
      return { ...base, ...patch };
    });
  }, []);
  // Set when a drag dismisses the sheet: the exit continues from the finger.
  const [flingMs, setFlingMs] = useState<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const closingRef = useRef(false);
  const redirectedRef = useRef(false);

  const source = safeUrl(item.url) || "";
  const target = proxyTarget || frame?.finalUrl || frame?.url || source;
  const title = plain(item.title || domain(source));
  const site = domain(target || source);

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

  const revealIsland = useCallback(() => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setIslandHidden(false);
  }, []);
  const scheduleHideIsland = useCallback((collapsed: boolean) => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = null;
    if (!collapsed) { setIslandHidden(false); return; }
    hideTimer.current = window.setTimeout(() => setIslandHidden(true), 2500);
  }, []);

  // The sheet is an overlay: lock the background scroller and restore it on
  // unmount without touching window.scrollY, so the feed returns to the exact
  // row the reader left.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.classList.add("web-sheet-open");
    closeRef.current?.focus({ preventScroll: true });
    const opener = state.opener;
    prefetchDiscussion(state.id);
    return () => {
      document.body.style.overflow = previous;
      document.documentElement.classList.remove("web-sheet-open");
      opener?.focus?.({ preventScroll: true });
    };
  }, [state.opener, state.id]);

  useEffect(() => {
    let active = true;
    const id = state.id;
    redirectedRef.current = false;
    void api<FrameInfo>(`/api/frame?id=${id}`)
      .then(value => { if (active) patchContent(id, { frame: value }); })
      .catch(reason => { if (active) patchContent(id, { frame: { error: reason instanceof Error ? reason.message : "This page could not be checked." } }); });
    void read<BriefItemResponse>(`/api/hn?action=item&id=${id}&brief=1`)
      .then(value => { if (active && value.item) patchContent(id, { item: value.item }); })
      .catch(() => {});
    return () => { active = false; };
  }, [state.id, patchContent]);

  const frameFailed = Boolean(frame?.error || (frame?.reason && TERMINAL_REASONS.has(frame.reason)));
  const launchExternal = useCallback((destination: string) => {
    const clean = safeUrl(destination);
    if (!clean || redirectedRef.current || closingRef.current) return;
    redirectedRef.current = true;
    const popup = window.open(clean, "_blank");
    if (popup) {
      try { popup.opener = null; } catch {}
      requestClose();
      return;
    }
    window.location.assign(clean);
  }, [requestClose]);

  useEffect(() => {
    if (frameFailed || proxyFailed || (timedOut && !loaded)) launchExternal(target);
  }, [frameFailed, proxyFailed, timedOut, loaded, target, launchExternal]);

  useEffect(() => {
    if (!frame || frameFailed || loaded || proxyFailed) return;
    const id = state.id;
    const timer = window.setTimeout(() => patchContent(id, { timedOut: true }), 10000);
    return () => window.clearTimeout(timer);
  }, [state.id, frame, frameFailed, loaded, proxyFailed, reloadKey, proxyTarget, patchContent]);

  useEffect(() => {
    const id = state.id;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: string; url?: string } | null;
      if (!data || typeof data !== "object") return;
      if (data.type === "hacx-proxy-failed") {
        patchContent(id, { proxyFailed: true });
        return;
      }
      if (data.type === "hacx-proxy-nav" && typeof data.url === "string") {
        const nextUrl = safeUrl(data.url);
        if (nextUrl) patchContent(id, { loaded: false, timedOut: false, proxyTarget: nextUrl });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [state.id, patchContent]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        requestClose();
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
  }, [requestClose]);

  // Drag down from the top edge strip (a cross-origin iframe keeps its own
  // touches): the sheet follows, scales down slightly, rounds its top corners
  // and the backdrop fades; release past the threshold flings it off the bottom
  // from where the finger let go.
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
    if ((event.target as Element).closest("button, a, [role=menu], .article-bar, .browser-island, .post-sheet")) return;
    startDrag(event.pointerId, event.clientY, event.timeStamp);
  };
  const onChromePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const wasMoved = drag.current?.moved;
    if (moveDrag(event.pointerId, event.clientY, event.timeStamp) && !wasMoved) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onChromePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => endDrag(event.pointerId);

  const imageOnly = !!frame && !frameFailed && frame.kind === "image" && !!target && !(timedOut && !loaded);
  const direct = !!(frame?.frameable && frame.finalUrl && !proxyTarget && !(timedOut && !loaded));
  const proxySrc = target ? `/api/proxy?url=${encodeURIComponent(target)}` : "";
  const useProxy = !!frame && !frameFailed && !imageOnly && !direct && !proxyFailed && !!target && !(timedOut && !loaded);
  const iframe = direct || useProxy;

  return createPortal(<div className="web-sheet-layer">
    <div className={`web-sheet-backdrop${closing ? " is-closing" : ""}`} aria-hidden="true" onClick={() => requestClose()} />
    <section
      ref={sheetRef}
      className={`web-sheet${flingMs !== null ? " is-flung" : closing ? " is-closing" : ""}`}
      style={{ "--post-sheet-peek": `${peekHeight}px`, "--post-progress": String(progress), ...(flingMs !== null ? { "--web-fling-ms": `${flingMs}ms` } : {}) } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label="In-app browser"
    >
      <div className="web-content" onScroll={() => { if (peek === "collapsed") setIslandHidden(true); }}>
        {iframe ? <iframe
          ref={iframeRef}
          key={`${state.id}:${direct ? frame!.finalUrl : proxySrc}:${reloadKey}`}
          title={title}
          src={direct ? frame!.finalUrl : proxySrc}
          sandbox={direct ? DIRECT_SANDBOX : PROXY_SANDBOX}
          referrerPolicy="no-referrer"
          className={loaded ? "is-loaded" : undefined}
          onLoad={() => patchContent(state.id, { loaded: true })}
          onError={() => patchContent(state.id, { proxyFailed: true })}
        /> : imageOnly ? (
          <div className="web-image-wrap">
            <img src={target} alt={title} referrerPolicy="no-referrer" onLoad={() => patchContent(state.id, { loaded: true })} onError={() => patchContent(state.id, { proxyFailed: true })} />
          </div>
        ) : null}
        {(!frame || ((iframe || imageOnly) && !loaded)) && <div className="web-loading" aria-label="Loading page"><span className="hacx-feed-spinner" aria-hidden="true" /></div>}
        {islandHidden && <button type="button" className="web-touch-catcher" aria-label="Show browser controls" onPointerDown={event => { event.preventDefault(); revealIsland(); }} />}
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
      <BrowserIsland
        closeRef={closeRef}
        domain={site}
        url={target}
        collapsed={peek === "collapsed"}
        hidden={islandHidden || progress > 0.85}
        onClose={() => requestClose()}
        onReload={() => { redirectedRef.current = false; patchContent(state.id, { proxyFailed: false, timedOut: false, loaded: false }); setReloadKey(n => n + 1); revealIsland(); }}
      />
      <PostSheet
        id={state.id}
        item={item}
        sourceUrl={target}
        onBack={() => requestClose()}
        onMetrics={({ peek: next, peekHeight: nextHeight, progress: nextProgress }) => {
          setPeek(next);
          setProgress(nextProgress);
          setPeekHeight(nextHeight);
          scheduleHideIsland(next === "collapsed" && nextProgress < 0.1);
        }}
      />
    </section>
  </div>, document.body);
}
