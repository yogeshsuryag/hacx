"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { ArticleBar } from "@/components/article-bar";
import { Discussion } from "@/components/discussion";
import type { Item } from "@/lib/hn";

export type PostPeek = "collapsed" | "expanded" | "open";

const EASE = "cubic-bezier(.23, 1, .32, 1)";
const SETTLE_MS = 280;
const SCRIM_MAX = 0.78;

type Metrics = { y: number; peek: PostPeek; peekHeight: number; progress: number; locked: boolean };

export function PostSheet({
  id,
  item,
  sourceUrl,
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
  const peekRef = useRef<HTMLElement | null>(null);
  const topbarRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startY: number; origin: number; lastY: number; lastT: number; v: number; moved: boolean } | null>(null);
  const yRef = useRef(0);
  const peekHeights = useRef({ collapsed: 72, expanded: 200 });
  const lockedRef = useRef(false);
  const peekNow = useRef<PostPeek>("expanded");
  const [peek, setPeek] = useState<PostPeek>("expanded");
  const [locked, setLocked] = useState(false);
  const [progress, setProgress] = useState(0);
  const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const viewport = () => window.innerHeight;
  const topbarHeight = () => Math.max(48, topbarRef.current?.offsetHeight || 56);

  const offsets = () => {
    const vh = viewport();
    const { collapsed, expanded } = peekHeights.current;
    return { open: topbarHeight(), expanded: Math.max(0, vh - expanded), collapsed: Math.max(0, vh - collapsed), vh };
  };

  const progressOf = (y: number) => {
    const { open, expanded } = offsets();
    return Math.min(1, Math.max(0, (expanded - y) / Math.max(1, expanded - open)));
  };

  const emit = (y: number, next: PostPeek, isLocked: boolean) => {
    const value = progressOf(y);
    setProgress(value);
    onMetrics?.({ y, peek: next, peekHeight: Math.max(0, viewport() - y), progress: value, locked: isLocked });
  };

  const classify = (y: number): PostPeek => {
    const { open, expanded, collapsed } = offsets();
    const midOpen = (open + expanded) / 2;
    const midCollapse = (expanded + collapsed) / 2;
    if (y <= midOpen) return "open";
    if (y >= midCollapse) return "collapsed";
    return "expanded";
  };

  const apply = (y: number, animate: boolean, nextPeek?: PostPeek, isLocked = lockedRef.current) => {
    const node = sheet.current;
    if (!node) return;
    yRef.current = y;
    node.style.transition = animate && !reduced() ? `transform ${SETTLE_MS}ms ${EASE}` : "none";
    node.style.transform = `translate3d(0, ${y}px, 0)`;
    const peekState = nextPeek ?? classify(y);
    peekNow.current = peekState;
    node.dataset.peek = peekState;
    if (isLocked) node.dataset.locked = "true";
    else delete node.dataset.locked;
    emit(y, peekState, isLocked);
  };

  const measure = useCallback(() => {
    const bar = peekRef.current;
    if (!bar) return;
    const extras = Array.from(bar.querySelectorAll<HTMLElement>(".article-bar-author, .article-bar-title"));
    let extra = 0;
    for (const el of extras) {
      const prev = el.style.display;
      if (getComputedStyle(el).display === "none") el.style.display = "flex";
      const style = getComputedStyle(el);
      extra += el.offsetHeight + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
      el.style.display = prev;
    }
    const current = bar.getBoundingClientRect().height;
    const collapsedNow = bar.closest(".post-sheet")?.getAttribute("data-peek") === "collapsed";
    const expanded = collapsedNow ? current + extra : current;
    const collapsed = collapsedNow ? current : Math.max(56, current - extra);
    peekHeights.current.expanded = Math.max(collapsed + 40, expanded);
    peekHeights.current.collapsed = collapsed;
  }, []);

  useLayoutEffect(() => {
    measure();
    if (peekNow.current === "open") return;
    const peekState = (sheet.current?.dataset.peek as PostPeek) || "expanded";
    const offs = offsets();
    const target = peekState === "collapsed" ? offs.collapsed : offs.expanded;
    apply(target, false, peekState, false);
  }, [id, item?.title, item?.by, measure]);

  const setLockedState = (value: boolean) => {
    lockedRef.current = value;
    setLocked(value);
    if (sheet.current) {
      if (value) sheet.current.dataset.locked = "true";
      else delete sheet.current.dataset.locked;
    }
  };

  const settleTo = (next: PostPeek) => {
    const offs = offsets();
    const y = next === "open" ? offs.open : next === "collapsed" ? offs.collapsed : offs.expanded;
    if (next !== "open") {
      const thread = threadRef.current;
      if (thread) thread.scrollTop = 0;
      setLockedState(false);
    }
    setPeek(next);
    peekNow.current = next;
    apply(y, !reduced(), next, next === "open" ? lockedRef.current : false);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest("button, a, [role=menu], [role=menuitem]") && !(event.target as Element).closest(".article-bar-handle, .post-sheet-topbar")) return;
    if (lockedRef.current && threadRef.current && threadRef.current.scrollTop > 4) return;
    drag.current = { id: event.pointerId, startY: event.clientY, origin: yRef.current, lastY: event.clientY, lastT: event.timeStamp, v: 0, moved: false };
  };

  useEffect(() => {
    const track = (event: PointerEvent) => {
      const state = drag.current;
      const node = sheet.current;
      if (!state || state.id !== event.pointerId || !node) return;
      const dy = event.clientY - state.startY;
      if (Math.abs(dy) > 10) {
        state.moved = true;
        if (lockedRef.current && dy > 0) setLockedState(false);
      }
      const dt = Math.max(1, event.timeStamp - state.lastT);
      state.v = (event.clientY - state.lastY) / dt;
      state.lastY = event.clientY;
      state.lastT = event.timeStamp;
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
      if (!state.moved || Math.abs(yRef.current - state.origin) < 10) return;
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
    const touchMove = (event: TouchEvent) => {
      if (!drag.current) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (drag.current.moved) event.preventDefault();
      track({ pointerId: drag.current.id, timeStamp: event.timeStamp, clientY: touch.clientY } as PointerEvent);
    };
    const touchEnd = (event: TouchEvent) => {
      if (!drag.current) return;
      const touch = event.changedTouches[0];
      const clientY = touch ? touch.clientY : drag.current.lastY;
      release({ pointerId: drag.current.id, timeStamp: event.timeStamp, clientY } as PointerEvent);
    };
    window.addEventListener("pointermove", track);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("touchcancel", touchEnd);
    return () => {
      window.removeEventListener("pointermove", track);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", touchEnd);
    };
  }, []);

  const onThreadScroll = () => {
    const thread = threadRef.current;
    if (!thread || peekNow.current !== "open" || drag.current) return;
    const next = thread.scrollTop > 4;
    if (next !== lockedRef.current) {
      setLockedState(next);
      emit(yRef.current, "open", next);
    }
  };

  const onThreadPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (peekNow.current !== "open") return;
    const thread = threadRef.current;
    if (!thread || thread.scrollTop > 4) return;
    onPointerDown(event);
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
      >
        <ArticleBar
          id={id}
          item={item}
          sourceUrl={sourceUrl}
          collapsed={peek === "collapsed"}
          barRef={peekRef}
          onOpenPost={() => settleTo("open")}
          onPointerDown={onPointerDown}
        />
        <div
          ref={threadRef}
          className="post-sheet-thread"
          onScroll={onThreadScroll}
          onPointerDown={onThreadPointerDown}
        >
          <Discussion id={id} initialItem={item} active={false} embedded showDock={peek === "open"} />
        </div>
      </div>
    </div>
  );
}
