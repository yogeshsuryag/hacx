"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { Discussion } from "@/components/discussion";
import type { Item } from "@/lib/hn";

export type PostPeek = "collapsed" | "expanded" | "open";

const EASE = "cubic-bezier(.23, 1, .32, 1)";
const SETTLE_MS = 280;
const SCRIM_MAX = 0.78;
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const viewport = () => window.innerHeight;

type Metrics = { y: number; peek: PostPeek; peekHeight: number; progress: number; locked: boolean };

export function PostSheet({
  id,
  item,
  onBack,
  onMetrics,
}: {
  id: number;
  item?: Item;
  sourceUrl?: string;
  onBack: () => void;
  onMetrics?: (metrics: Metrics) => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const topbarRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; startY: number; origin: number; originPeek: PostPeek; lastY: number; lastT: number; v: number; moved: boolean } | null>(null);
  const suppressHandleClick = useRef(false);
  const suppressTimer = useRef(0);
  const prevId = useRef(id);
  const yRef = useRef(0);
  const peekHeights = useRef({ collapsed: 72, expanded: 220 });
  const lockedRef = useRef(false);
  const peekNow = useRef<PostPeek>("expanded");
  const [peek, setPeek] = useState<PostPeek>("expanded");
  const [locked, setLocked] = useState(false);
  const [progress, setProgress] = useState(0);
  const onMetricsRef = useRef(onMetrics);
  useLayoutEffect(() => {
    onMetricsRef.current = onMetrics;
  }, [onMetrics]);

  const topbarHeight = useCallback(() => Math.max(48, topbarRef.current?.offsetHeight || 56), []);

  const offsets = useCallback(() => {
    const vh = viewport();
    const { collapsed, expanded } = peekHeights.current;
    return { open: topbarHeight(), expanded: Math.max(0, vh - expanded), collapsed: Math.max(0, vh - collapsed), vh };
  }, [topbarHeight]);

  const progressOf = useCallback((y: number) => {
    const { open, expanded } = offsets();
    return Math.min(1, Math.max(0, (expanded - y) / Math.max(1, expanded - open)));
  }, [offsets]);

  const emit = useCallback((y: number, next: PostPeek, isLocked: boolean) => {
    const value = progressOf(y);
    const peekHeight = Math.max(0, viewport() - y);
    setProgress(value);
    const layer = sheet.current?.parentElement;
    layer?.style.setProperty("--post-sheet-peek", `${peekHeight}px`);
    (layer?.closest(".web-sheet") as HTMLElement | null)?.style.setProperty("--post-sheet-peek", `${peekHeight}px`);
    onMetricsRef.current?.({ y, peek: next, peekHeight, progress: value, locked: isLocked });
  }, [progressOf]);

  const classify = useCallback((y: number): PostPeek => {
    const { open, expanded, collapsed } = offsets();
    const midOpen = (open + expanded) / 2;
    const midCollapse = (expanded + collapsed) / 2;
    if (y <= midOpen) return "open";
    if (y >= midCollapse) return "collapsed";
    return "expanded";
  }, [offsets]);

  const apply = useCallback((y: number, animate: boolean, nextPeek?: PostPeek, isLocked?: boolean) => {
    const node = sheet.current;
    if (!node) return;
    const nextLocked = isLocked ?? lockedRef.current;
    yRef.current = y;
    node.style.transition = animate && !reduced() ? `transform ${SETTLE_MS}ms ${EASE}` : "none";
    node.style.transform = `translate3d(0, ${y}px, 0)`;
    node.style.setProperty("--post-sheet-y", `${Math.max(0, y)}px`);
    const peekState = nextPeek ?? classify(y);
    peekNow.current = peekState;
    node.dataset.peek = peekState;
    if (nextLocked) node.dataset.locked = "true";
    else delete node.dataset.locked;
    emit(y, peekState, nextLocked);
  }, [classify, emit]);

  const measure = useCallback(() => {
    const handleH = handleRef.current?.offsetHeight || 24;
    const actions = threadRef.current?.querySelector<HTMLElement>(".story-detail .story-actions");
    const meta = threadRef.current?.querySelector<HTMLElement>(".story-detail .story-meta");
    const safe = 10;
    const collapsed = Math.max(56, handleH + (actions?.offsetHeight || 44) + safe);
    peekHeights.current.collapsed = collapsed;
    // Docked peek is a clip of the real post: handle + author + title + a sliver
    // of the card. Don't size it to the full story (that would cover the site
    // and the browser island).
    // r31: docked shows only the avatar + name row and the stats row; the
    // body (title, card, timestamp) grows in as the sheet opens.
    if (actions && meta) sheet.current?.style.setProperty("--dock-shift", `${Math.max(0, actions.offsetTop - meta.offsetTop - meta.offsetHeight)}px`);
    if (peekNow.current !== "collapsed") {
      const top = handleH + 12 + Math.max(40, meta?.offsetHeight || 40) + (actions?.offsetHeight || 44) + 8;
      peekHeights.current.expanded = Math.min(Math.max(collapsed + 40, top), Math.round(viewport() * 0.32));
    }
  }, []);

  useLayoutEffect(() => {
    measure();
    if (prevId.current !== id) {
      prevId.current = id;
      drag.current = null;
    } else if (drag.current) {
      return;
    }
    if (peekNow.current === "open") return;
    const peekState = (sheet.current?.dataset.peek as PostPeek) || "expanded";
    const offs = offsets();
    const target = peekState === "collapsed" ? offs.collapsed : offs.expanded;
    apply(target, false, peekState, false);
  }, [id, item?.title, item?.by, item?.descendants, measure, offsets, apply]);
  useEffect(() => {
    if (peek === "open" && document.documentElement.dataset.chrome === "hidden") dispatchEvent(new Event("hacx-expand-chrome"));
  }, [peek]);
  // r31: the thread renders its post after its own fetch; re-measure the dock
  // once the author and stats rows exist (sizes only, no layout writes).
  useEffect(() => {
    const root = threadRef.current?.firstElementChild;
    if (!root || typeof ResizeObserver === "undefined") return;
    let last = "";
    const syncDock = () => {
      const actions = threadRef.current?.querySelector<HTMLElement>(".story-detail .story-actions");
      const key = `${viewport()}:${actions?.offsetTop}:${actions?.offsetHeight}`;
      if (key === last) return;
      last = key;
      measure();
      if (peekNow.current === "open" || drag.current) return;
      const peekState = (sheet.current?.dataset.peek as PostPeek) || "expanded";
      const offs = offsets();
      apply(peekState === "collapsed" ? offs.collapsed : offs.expanded, false, peekState, false);
    };
    // A rotating phone can shrink the viewport without resizing the thread.
    const observer = new ResizeObserver(syncDock);
    observer.observe(root);
    window.addEventListener("resize", syncDock);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncDock);
    };
  }, [id, measure, offsets, apply]);

  const setLockedState = useCallback((value: boolean) => {
    lockedRef.current = value;
    setLocked(value);
    if (sheet.current) {
      if (value) sheet.current.dataset.locked = "true";
      else delete sheet.current.dataset.locked;
    }
  }, []);

  const settleTo = useCallback((next: PostPeek, nextLocked?: boolean) => {
    const offs = offsets();
    const y = next === "open" ? offs.open : next === "collapsed" ? offs.collapsed : offs.expanded;
    if (next !== "open") {
      const thread = threadRef.current;
      if (thread) thread.scrollTop = 0;
      setLockedState(false);
    } else if (nextLocked !== undefined) {
      setLockedState(nextLocked);
    }
    setPeek(next);
    peekNow.current = next;
    apply(y, !reduced(), next, next === "open" ? (nextLocked ?? lockedRef.current) : false);
  }, [apply, offsets, setLockedState]);

  const clearHandleSuppression = useCallback(() => {
    if (suppressTimer.current) { window.clearTimeout(suppressTimer.current); suppressTimer.current = 0; }
    suppressHandleClick.current = false;
  }, []);

  const armHandleSuppression = useCallback(() => {
    clearHandleSuppression();
    suppressHandleClick.current = true;
    suppressTimer.current = window.setTimeout(() => {
      suppressTimer.current = 0;
      suppressHandleClick.current = false;
    }, 350);
  }, [clearHandleSuppression]);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || drag.current) return;
    clearHandleSuppression();
    const target = event.target as Element;
    // Only the sheet itself (handle / peek / open thread at the top) may start a drag.
    if (!sheet.current?.contains(target)) return;
    if (peekNow.current === "open") {
      if (target.closest("button, a, [role=menu], [role=menuitem]") && !target.closest(".article-bar-handle")) return;
      if ((threadRef.current?.scrollTop || 0) > 4) return;
    }
    drag.current = { id: event.pointerId, startY: event.clientY, origin: yRef.current, originPeek: peekNow.current, lastY: event.clientY, lastT: event.timeStamp, v: 0, moved: false };
  };

  useEffect(() => {
    const restoreOrigin = (originPeek: PostPeek) => {
      settleTo(originPeek, originPeek === "open" ? (threadRef.current?.scrollTop || 0) > 4 : false);
    };
    const track = (event: PointerEvent) => {
      const state = drag.current;
      const node = sheet.current;
      if (!state || state.id !== event.pointerId || !node) return;
      const dy = event.clientY - state.startY;
      if (Math.abs(dy) > 10) {
        state.moved = true;
        if (lockedRef.current && dy > 0) setLockedState(false);
      }
      if (event.clientY !== state.lastY || event.timeStamp - state.lastT > 16) {
        const dt = Math.max(1, event.timeStamp - state.lastT);
        state.v = (event.clientY - state.lastY) / dt;
        state.lastY = event.clientY;
        state.lastT = event.timeStamp;
      }
      if (!state.moved) return;
      const { collapsed } = offsets();
      const y = Math.min(collapsed, Math.max(0, state.origin + dy));
      const next = classify(y);
      if (next !== peekNow.current) setPeek(next);
      apply(y, false, next, false);
    };
    const release = (event: PointerEvent) => {
      const state = drag.current;
      if (!state || state.id !== event.pointerId) return;
      drag.current = null;
      if (!state.moved) return;
      armHandleSuppression();
      if (Math.abs(yRef.current - state.origin) < 10) {
        restoreOrigin(state.originPeek);
        return;
      }
      const y = yRef.current;
      const { open, expanded, collapsed } = offsets();
      const midOpen = Math.max(open + (expanded - open) * 0.55, expanded - 120);
      const midCollapse = (expanded + collapsed) / 2;
      const pulledUp = state.origin - y;
      const pulledDown = y - state.origin;
      if (state.origin <= open + 24 && (pulledDown > 100 || (state.v > 0.2 && y > open + 40))) settleTo("expanded");
      else if (y <= midOpen || (state.origin <= expanded + 8 && (pulledUp > 80 || (state.v < -0.2 && y < expanded)))) settleTo("open");
      else if (y >= midCollapse || (state.v > 0.35 && y > expanded)) settleTo("collapsed");
      else settleTo("expanded");
    };
    const cancel = (pointerId?: number) => {
      const state = drag.current;
      if (!state || (pointerId !== undefined && state.id !== pointerId)) return;
      drag.current = null;
      if (state.moved) restoreOrigin(state.originPeek);
    };
    const onPointerCancel = (event: PointerEvent) => cancel(event.pointerId);
    const onBlur = () => cancel();
    const touchMove = (event: TouchEvent) => {
      if (!drag.current) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (drag.current.moved) event.preventDefault();
      track({ pointerId: drag.current.id, timeStamp: event.timeStamp, clientY: touch.clientY } as PointerEvent);
    };
    const touchEnd = (event: TouchEvent) => {
      if (!drag.current || event.touches.length > 0) return;
      const touch = event.changedTouches[0];
      const clientY = touch ? touch.clientY : drag.current.lastY;
      release({ pointerId: drag.current.id, timeStamp: event.timeStamp, clientY } as PointerEvent);
    };
    const touchCancel = () => cancel();
    window.addEventListener("pointermove", track);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("touchcancel", touchCancel);
    window.addEventListener("blur", onBlur);
    return () => {
      clearHandleSuppression();
      window.removeEventListener("pointermove", track);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", touchCancel);
      window.removeEventListener("blur", onBlur);
    };
  }, [apply, armHandleSuppression, classify, clearHandleSuppression, offsets, setLockedState, settleTo]);

  const onThreadScroll = () => {
    const thread = threadRef.current;
    if (!thread || peekNow.current !== "open" || drag.current) return;
    const next = thread.scrollTop > 4;
    if (next !== lockedRef.current) {
      setLockedState(next);
      emit(yRef.current, "open", next);
    }
  };

  return (
    <div className="post-sheet-layer" style={{ "--post-progress": progress } as CSSProperties}>
      <div className="post-sheet-scrim" style={{ opacity: progress * SCRIM_MAX }} aria-hidden="true" />
      <div
        ref={topbarRef}
        className={`post-sheet-topbar${progress > 0.15 ? " is-on" : ""}`}
        style={{ opacity: progress, pointerEvents: progress > 0.15 ? "auto" : "none" }}
      >
        <button type="button" className="post-sheet-back" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        <strong>Post</strong>
      </div>
      <div
        ref={sheet}
        className="post-sheet"
        data-peek={peek}
        data-locked={locked || undefined}
        style={{ transform: `translate3d(0, 100%, 0)` } as CSSProperties}
        onPointerDown={onPointerDown}
      >
        <button
          ref={handleRef}
          type="button"
          className="article-bar-handle"
          aria-label="Open post"
          onClick={(event) => {
            if (suppressHandleClick.current && event.detail !== 0) {
              clearHandleSuppression();
              return;
            }
            clearHandleSuppression();
            settleTo("open");
          }}
        >
          <span />
        </button>
        <div ref={threadRef} className="post-sheet-thread" onScroll={onThreadScroll}>
          <Discussion id={id} initialItem={item} active={false} embedded showDock={peek === "open"} />
        </div>
      </div>
    </div>
  );
}
