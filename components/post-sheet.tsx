"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ArticleBar } from "@/components/article-bar";
import { Discussion } from "@/components/discussion";
import type { Item } from "@/lib/hn";

export type PostPeek = "collapsed" | "expanded";

const EASE = "cubic-bezier(.23, 1, .32, 1)";
const SETTLE_MS = 280;

type Metrics = { y: number; peek: PostPeek; peekHeight: number };

export function PostSheet({
  id,
  item,
  sourceUrl,
  onOpenPost,
  onMetrics,
}: {
  id: number;
  item?: Item;
  sourceUrl?: string;
  onOpenPost: () => void;
  onMetrics?: (metrics: Metrics) => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const peekRef = useRef<HTMLElement | null>(null);
  const drag = useRef<{ id: number; startY: number; origin: number; lastY: number; lastT: number; v: number; moved: boolean } | null>(null);
  const yRef = useRef(0);
  const peekHeights = useRef({ collapsed: 72, expanded: 200 });
  const [peek, setPeek] = useState<PostPeek>("expanded");
  const committed = useRef(false);
  const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const viewport = () => window.innerHeight;

  const offsets = () => {
    const vh = viewport();
    const { collapsed, expanded } = peekHeights.current;
    return { open: 0, expanded: Math.max(0, vh - expanded), collapsed: Math.max(0, vh - collapsed), vh };
  };

  const emit = (y: number, next: PostPeek) => {
    const peekHeight = Math.max(0, viewport() - y);
    onMetrics?.({ y, peek: next, peekHeight });
  };

  const apply = (y: number, animate: boolean, nextPeek = peek) => {
    const node = sheet.current;
    if (!node) return;
    yRef.current = y;
    node.style.transition = animate && !reduced() ? `transform ${SETTLE_MS}ms ${EASE}` : "none";
    node.style.transform = `translate3d(0, ${y}px, 0)`;
    const mid = (offsets().expanded + offsets().collapsed) / 2;
    const peekNow: PostPeek = nextPeek ?? (y >= mid ? "collapsed" : "expanded");
    node.dataset.peek = peekNow;
    emit(y, peekNow);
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
    if (committed.current) return;
    const peekNow = (sheet.current?.dataset.peek as PostPeek) || "expanded";
    const target = peekNow === "collapsed" ? offsets().collapsed : offsets().expanded;
    apply(target, false, peekNow);
    // Re-run when the post title/author land so peek heights stay accurate.
  }, [id, item?.title, item?.by, measure]);

  const settleTo = (next: PostPeek | "open") => {
    if (next === "open") {
      setPeek("expanded");
      apply(0, !reduced(), "expanded");
      const done = () => { if (!committed.current) { committed.current = true; onOpenPost(); } };
      if (reduced()) { done(); return; }
      window.setTimeout(done, SETTLE_MS + 20);
      return;
    }
    setPeek(next);
    apply(next === "collapsed" ? offsets().collapsed : offsets().expanded, !reduced(), next);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || committed.current) return;
    if ((event.target as Element).closest("button, a, [role=menu], [role=menuitem]") && !(event.target as Element).closest(".article-bar-handle")) return;
    drag.current = { id: event.pointerId, startY: event.clientY, origin: yRef.current, lastY: event.clientY, lastT: event.timeStamp, v: 0, moved: false };
  };

  useEffect(() => {
    const track = (event: PointerEvent) => {
      const state = drag.current;
      const node = sheet.current;
      if (!state || state.id !== event.pointerId || !node) return;
      const dy = event.clientY - state.startY;
      if (Math.abs(dy) > 10) state.moved = true;
      const dt = Math.max(1, event.timeStamp - state.lastT);
      state.v = (event.clientY - state.lastY) / dt;
      state.lastY = event.clientY;
      state.lastT = event.timeStamp;
      if (!state.moved) return;
      const y = Math.min(offsets().collapsed, Math.max(0, state.origin + dy));
      const mid = (offsets().expanded + offsets().collapsed) / 2;
      const next: PostPeek = y >= mid ? "collapsed" : "expanded";
      apply(y, false, next);
    };
    const release = (event: PointerEvent) => {
      const state = drag.current;
      if (!state || state.id !== event.pointerId) return;
      drag.current = null;
      if (!state.moved || Math.abs(yRef.current - state.origin) < 10) return;
      const y = yRef.current;
      const { expanded, collapsed } = offsets();
      const midOpen = Math.max(expanded - 120, expanded * 0.65);
      const midCollapse = (expanded + collapsed) / 2;
      const pulledUp = state.origin - y;
      if (y <= midOpen || (state.origin <= expanded + 8 && (pulledUp > 80 || (state.v < -0.2 && y < expanded)))) settleTo("open");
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

  return (
    <div
      ref={sheet}
      className="post-sheet"
      data-peek={peek}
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
      <div className="post-sheet-thread">
        <Discussion id={id} initialItem={item} active={false} embedded />
      </div>
    </div>
  );
}
