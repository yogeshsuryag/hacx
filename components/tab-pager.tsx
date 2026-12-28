"use client";
import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { measureTab } from "@/components/tab-indicator";
import { isRootScreen, pagerDecision, rubberBand, swipeVelocity, type SwipeSample } from "@/lib/gestures";
import { bindTouchGesture, type GesturePoint } from "@/lib/touch-gesture";

/** Duration of a tab tap page slide; the underline uses the same token. */
export const TAB_PAGE_MS = 280;
const EASE_OUT = "cubic-bezier(.23,1,.32,1)"; // --ease-out
const EASE_SETTLE = "cubic-bezier(.22,1,.36,1)"; // --ease-spring: a released drag keeps its momentum
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Pane = "current" | "prev" | "next" | "outgoing";

/**
 * X-style horizontal pager for a tab strip (Explore topics and search order,
 * Profile, Library). Every visited tab keeps its panel mounted; the current
 * one is in flow and its neighbours are parked beside it (absolute, hidden) so
 * a sideways drag can bring the next panel in 1:1 with the finger.
 *
 * - Tap: the old panel slides out and the new one in from the side of the
 *   chosen tab (280ms --ease-out), in step with the underline.
 * - Drag (touch): both panels and the underline follow the finger; the release
 *   commits by distance (20% width) or velocity, otherwise springs back. The
 *   first/last tab rubber-bands.
 * - Each tab keeps its own reading position. Once the page is scrolled past
 *   the strip, switching restores the new tab's own position; above that the
 *   page stays where it is.
 * - Reduced motion: no movement; the new panel fades in.
 */
export function TabPager<K extends string>({
  tabs,
  current,
  onSelect,
  render,
  stripRef,
  className = "",
  panelClassName = "",
  panelProps,
}: {
  tabs: readonly K[];
  current: K;
  /** Select a tab exactly like a tap on it. */
  onSelect: (tab: K) => void;
  render: (tab: K, active: boolean) => ReactNode;
  stripRef: RefObject<HTMLElement | null>;
  className?: string;
  panelClassName?: string;
  /** Extra attributes for the current panel (role="tabpanel", ids...). */
  panelProps?: (tab: K) => HTMLAttributes<HTMLDivElement>;
}) {
  const pagerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<K[]>([current]);
  const [neighboursReady, setNeighboursReady] = useState(false);
  const [shown, setShown] = useState(current);
  const [outgoing, setOutgoing] = useState<K | null>(null);
  const [swipeCommitted, setSwipeCommitted] = useState<K | null>(null);
  // Set right before a committed swipe selects its target: that change has
  // already been animated by the finger, so it must not slide a second time.
  const committed = useRef<K | null>(null);
  const previous = useRef(current);
  const scrollByTab = useRef(new Map<K, number>());
  const animations = useRef<Animation[]>([]);
  const animationGeneration = useRef(0);
  const interruptGesture = useRef<(() => void) | null>(null);
  const tabsRef = useRef(tabs);
  const onSelectRef = useRef(onSelect);
  useLayoutEffect(() => {
    tabsRef.current = tabs;
    onSelectRef.current = onSelect;
  }, [tabs, onSelect]);

  // Derived state: a change of the selected tab starts a slide from the panel
  // that was showing (unless a swipe already carried it there) and keeps the
  // visited panel mounted.
  if (shown !== current) {
    setShown(current);
    setOutgoing(swipeCommitted === current || reducedMotion() || !tabs.includes(shown) ? null : shown);
    if (swipeCommitted !== null) setSwipeCommitted(null);
    if (!mounted.includes(current)) setMounted((list) => list.includes(current) ? list : [...list, current]);
  }
  useEffect(() => {
    const timer = setTimeout(() => setNeighboursReady(true), 300);
    return () => clearTimeout(timer);
  }, []);

  const index = tabs.indexOf(current);
  const prevTab = neighboursReady && index > 0 ? tabs[index - 1] : null;
  const nextTab = neighboursReady && index >= 0 && index < tabs.length - 1 ? tabs[index + 1] : null;
  const paneOf = (tab: K): Pane | null =>
    tab === current ? "current" : tab === outgoing ? "outgoing" : tab === prevTab ? "prev" : tab === nextTab ? "next" : null;
  const rendered = tabs.filter((tab) => tab === current || tab === outgoing || tab === prevTab || tab === nextTab || mounted.includes(tab));

  // How far the page is scrolled past the top of the panels (negative while
  // the panels start below the viewport top). Layout-stable, unlike the strip
  // position, which moves with the collapsing chrome.
  const depth = useCallback(() => -(pagerRef.current?.getBoundingClientRect().top ?? 0), []);
  // Window scroll that shows `tab` at its own remembered depth. A tab not seen
  // yet starts at its top: right under the strip if the page is scrolled past
  // it, otherwise the page stays where it is.
  const scrollFor = useCallback((tab: K, currentDepth: number) => {
    const underStrip = -Math.max(0, stripRef.current?.getBoundingClientRect().bottom ?? 0);
    return window.scrollY + (scrollByTab.current.get(tab) ?? Math.min(currentDepth, underStrip)) - currentDepth;
  }, [stripRef]);

  const cancelAnimations = useCallback(() => {
    animationGeneration.current++;
    animations.current.forEach((animation) => animation.cancel());
    animations.current = [];
  }, []);
  const clearVisuals = useCallback(() => {
    const pager = pagerRef.current;
    if (!pager) return;
    for (const panel of pager.querySelectorAll<HTMLElement>(":scope > .tab-pager-panel")) {
      panel.style.removeProperty("transform");
    }
    delete pager.dataset.paging;
    const line = stripRef.current?.querySelector<HTMLElement>(".tab-indicator");
    line?.style.removeProperty("transition");
    line?.style.removeProperty("transform");
    line?.style.removeProperty("width");
  }, [stripRef]);

  useLayoutEffect(() => {
    const pager = pagerRef.current;
    if (!pager || previous.current === current) return;
    interruptGesture.current?.();
    const oldTab = previous.current;
    previous.current = current;
    const wasSwipe = committed.current === current;
    committed.current = null;
    const currentDepth = depth();
    scrollByTab.current.set(oldTab, currentDepth);
    const before = window.scrollY;
    const target = scrollFor(current, currentDepth);
    cancelAnimations();
    clearVisuals();
    window.scrollTo({ top: target, behavior: "instant" });
    const landed = window.scrollY;
    // A tab change can also go through nav(), whose scroll restore runs in the
    // next frame. Re-assert this tab's position after it, still before paint.
    const frame = requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - landed) > 1) window.scrollTo({ top: landed, behavior: "instant" });
    });
    const incoming = pager.querySelector<HTMLElement>(':scope > .tab-pager-panel[data-pane="current"]');
    const leaving = pager.querySelector<HTMLElement>(':scope > .tab-pager-panel[data-pane="outgoing"]');
    if (wasSwipe || !incoming) return () => cancelAnimationFrame(frame);
    if (reducedMotion()) {
      const generation = animationGeneration.current;
      const animation = incoming.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "linear" });
      animations.current.push(animation);
      const clear = () => { if (generation === animationGeneration.current) animations.current = []; };
      animation.addEventListener("finish", clear, { once: true });
      animation.addEventListener("cancel", clear, { once: true });
      return () => cancelAnimationFrame(frame);
    }
    const dir = tabsRef.current.indexOf(current) > tabsRef.current.indexOf(oldTab) ? 1 : -1;
    const timing: KeyframeAnimationOptions = { duration: TAB_PAGE_MS, easing: EASE_OUT };
    animations.current.push(incoming.animate(
      [{ transform: `translate3d(${dir * 100}%, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
      timing,
    ));
    if (leaving) {
      // The window already moved to the new tab's position; hold the old panel
      // at the screen offset it had so it slides straight out sideways.
      const y = landed - before;
      animations.current.push(leaving.animate(
        [{ transform: `translate3d(0, ${y}px, 0)` }, { transform: `translate3d(${-dir * 100}%, ${y}px, 0)` }],
        timing,
      ));
    }
    let remaining = animations.current.length;
    const generation = animationGeneration.current;
    const done = () => {
      if (generation !== animationGeneration.current) return;
      if (--remaining) return;
      // Hide the old panel in the same frame its slide ends; it would
      // otherwise sit at rest under the new panel until React re-renders.
      leaving?.style.setProperty("visibility", "hidden");
      animations.current = [];
      setOutgoing((tab) => tab === oldTab ? null : tab);
    };
    for (const animation of animations.current) {
      animation.addEventListener("finish", done, { once: true });
      animation.addEventListener("cancel", done, { once: true });
    }
    return () => cancelAnimationFrame(frame);
  }, [cancelAnimations, clearVisuals, current, depth, scrollFor]);
  // Once a panel is no longer sliding out, drop that inline hide so the CSS
  // parking rules (and a later drag reveal) own its visibility again.
  useLayoutEffect(() => {
    const pager = pagerRef.current;
    if (!pager) return;
    for (const panel of pager.querySelectorAll<HTMLElement>(':scope > .tab-pager-panel:not([data-pane="outgoing"])')) {
      panel.style.removeProperty("visibility");
    }
  }, [outgoing, current]);
  // Nothing left to slide: drop the outgoing panel back to its parked state.
  useEffect(() => {
    if (outgoing === null || animations.current.length) return;
    setOutgoing(null);
  }, [outgoing]);

  // Sideways drag between panels (touch only).
  useEffect(() => {
    const pager = pagerRef.current;
    if (!pager) return;
    type Drag = {
      id: number; x: number; y: number; dx: number; locked: boolean | null; samples: SwipeSample[];
      width: number; depth: number; dir: -1 | 1 | 0; neighbour: HTMLElement | null; ty: number; settling?: boolean;
    };
    let drag: Drag | null = null;
    let settle: (() => void) | null = null;
    let cancelSettle: (() => void) | null = null;
    let suppressClick = false;
    let suppressTimer = 0;
    let refusalTimer = 0;
    const clearSuppressClick = () => {
      if (suppressTimer) { window.clearTimeout(suppressTimer); suppressTimer = 0; }
      suppressClick = false;
    };
    const clearRefusalTimer = () => {
      if (refusalTimer) { window.clearTimeout(refusalTimer); refusalTimer = 0; }
    };
    const interrupt = () => {
      drag = null;
      clearRefusalTimer();
      cancelSettle?.();
      clearVisuals();
    };
    interruptGesture.current = interrupt;
    const panel = (pane: Pane) => pager.querySelector<HTMLElement>(`:scope > .tab-pager-panel[data-pane="${pane}"]`);
    const indicator = () => stripRef.current?.querySelector<HTMLElement>(".tab-indicator") ?? null;
    const tabAt = (offset: number) => {
      const list = tabsRef.current;
      const at = list.indexOf(previous.current) + offset;
      return at >= 0 && at < list.length ? list[at] : null;
    };
    const tabNode = (tab: K) => [...(stripRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])][tabsRef.current.indexOf(tab)] ?? null;
    // t154u: the whole screen is the swipe surface (header, tab strip, cards,
    // links, media, the empty space under a short list), not just the panel.
    const surface: HTMLElement = pager.closest<HTMLElement>(".screen-motion") ?? pager;
    const excluded = (target: EventTarget | null) => {
      if (!(target instanceof Element) || !surface.contains(target)) return true;
      if (target.closest('input,textarea,select,[contenteditable=true],pre,code,dialog,.web-sheet-layer,.menu-sheet,.menu-sheet-backdrop,.x-viewer,.mobile-nav')) return true;
      // Another pager nested deeper (or a sibling pager) owns its own touches.
      const owner = target.closest(".tab-pager");
      if (owner && owner !== pager) return true;
      for (let element: Element | null = target; element && element !== surface; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (/(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth) return true;
      }
      return false;
    };
    const place = (d: Drag) => {
      const currentPanel = panel("current");
      const dir: -1 | 1 = d.dx < 0 ? -1 : 1;
      const targetTab = tabAt(-dir);
      const neighbour = targetTab ? panel(dir < 0 ? "next" : "prev") : null;
      if (dir !== d.dir || neighbour !== d.neighbour) {
        d.neighbour?.style.removeProperty("transform");
        d.dir = dir;
        d.neighbour = neighbour;
        d.ty = targetTab && neighbour ? scrollFor(targetTab, d.depth) - window.scrollY : 0;
        if (neighbour) pager.dataset.paging = dir < 0 ? "next" : "prev";
        else delete pager.dataset.paging;
      }
      const x = neighbour ? d.dx : rubberBand(d.dx);
      currentPanel?.style.setProperty("transform", `translate3d(${x}px, 0, 0)`);
      neighbour?.style.setProperty("transform", `translate3d(${x - dir * d.width}px, ${-d.ty}px, 0)`);
      const line = indicator();
      const strip = stripRef.current;
      const from = tabNode(previous.current);
      const to = targetTab && neighbour ? tabNode(targetTab) : null;
      if (line && strip && from && to) {
        const a = measureTab(strip, from), b = measureTab(strip, to);
        const p = Math.min(1, Math.abs(d.dx) / d.width);
        line.style.transition = "none";
        line.style.transform = `translateX(${a.x + (b.x - a.x) * p}px)`;
        line.style.width = `${a.w + (b.w - a.w) * p}px`;
      } else if (line) {
        line.style.removeProperty("transform");
        line.style.removeProperty("width");
      }
    };
    const finishSettle = () => { const end = settle; settle = null; end?.(); };
    const down = (event: GesturePoint) => {
      clearSuppressClick();
      if (drag || excluded(event.target)) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, locked: null, samples: [{ x: event.clientX, t: event.timeStamp }], width: pager.getBoundingClientRect().width || innerWidth, depth: 0, dir: 0, neighbour: null, ty: 0 };
    };
    const move = (event: GesturePoint) => {
      const d = drag;
      if (!d || d.id !== event.pointerId) return;
      const dx = event.clientX - d.x, dy = event.clientY - d.y;
      if (d.locked === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        d.locked = Math.abs(dx) > Math.abs(dy) * 1.2;
        if (!d.locked) { drag = null; return; }
        // On a pushed screen (a profile) the first tab hands a right swipe to
        // the back gesture instead of rubber-banding against it.
        if (dx > 0 && !tabAt(-1) && !isRootScreen(document.documentElement.dataset.screen)) { drag = null; return; }
        // A new drag takes over: land any running slide first.
        finishSettle();
        for (const animation of animations.current) animation.finish();
        d.depth = depth();
        // Follow the finger from the end of the slop so the panel never jumps.
        d.x += Math.sign(dx) * 10;
      }
      d.dx = event.clientX - d.x;
      d.samples.push({ x: event.clientX, t: event.timeStamp });
      if (d.samples.length > 16) d.samples.shift();
      if (!reducedMotion()) place(d);
    };
    const up = (event: GesturePoint) => {
      const d = drag;
      if (!d || d.id !== event.pointerId) return;
      drag = null;
      if (!d.locked) return;
      // The release point closes the velocity window: a drag that paused
      // before lifting reads as slow, not as the average of the whole drag.
      d.samples.push({ x: event.clientX, t: event.timeStamp });
      // A dragged release never opens the card under the finger. The tap
      // (if any) comes after touchend in its own task, so hold the guard a
      // little; the next touch clears it.
      clearSuppressClick();
      if (event.type !== "pointercancel") {
        suppressClick = true;
        suppressTimer = window.setTimeout(() => { suppressTimer = 0; suppressClick = false; }, 350);
      }
      const targetTab = d.dx === 0 ? null : tabAt(d.dx < 0 ? 1 : -1);
      const reduced = reducedMotion();
      const hasTarget = !!targetTab && (reduced || !!d.neighbour);
      const decision = pagerDecision(d.dx, d.width, swipeVelocity(d.samples, event.timeStamp), hasTarget);
      const commit = decision.commit && event.type !== "pointercancel" && !!targetTab;
      if (reduced) {
        clearVisuals();
        if (commit) onSelectRef.current(targetTab!);
        return;
      }
      const currentPanel = panel("current");
      const neighbour = d.neighbour;
      const line = indicator();
      const strip = stripRef.current;
      const duration = decision.duration;
      const timing: KeyframeAnimationOptions = { duration, easing: EASE_SETTLE, fill: "forwards" };
      const moving: Animation[] = [];
      const x0 = neighbour ? d.dx : rubberBand(d.dx);
      const dir = !commit && neighbour ? d.dir : d.dx < 0 ? -1 : 1;
      if (currentPanel) moving.push(currentPanel.animate([
        { transform: `translate3d(${x0}px, 0, 0)` },
        { transform: `translate3d(${commit ? dir * d.width : 0}px, 0, 0)` },
      ], timing));
      if (neighbour) moving.push(neighbour.animate([
        { transform: `translate3d(${x0 - dir * d.width}px, ${-d.ty}px, 0)` },
        { transform: `translate3d(${commit ? 0 : -dir * d.width}px, ${-d.ty}px, 0)` },
      ], timing));
      if (line && strip) {
        const node = tabNode(commit ? targetTab! : previous.current);
        if (node) {
          const end = measureTab(strip, node);
          line.style.transition = `transform ${duration}ms ${EASE_OUT}, width ${duration}ms ${EASE_OUT}`;
          line.style.transform = `translateX(${end.x}px)`;
          line.style.width = `${end.w}px`;
        }
      }
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        settle = null;
        cancelSettle = null;
        if (commit) {
          // Keep the end positions until the new tab is committed; the layout
          // effect then clears them and restores the tab's scroll before paint.
          for (const [i, animation] of moving.entries()) {
            const el = i === 0 ? currentPanel : neighbour;
            el?.style.setProperty("transform", i === 0 ? `translate3d(${dir * d.width}px, 0, 0)` : `translate3d(0, ${-d.ty}px, 0)`);
            animation.cancel();
          }
          committed.current = targetTab;
          setSwipeCommitted(targetTab);
          onSelectRef.current(targetTab!);
          // If the selection was refused, do not leave the panels parked.
          clearRefusalTimer();
          refusalTimer = window.setTimeout(() => {
            refusalTimer = 0;
            if (committed.current === targetTab && previous.current !== targetTab) {
              committed.current = null;
              setSwipeCommitted((tab) => tab === targetTab ? null : tab);
              clearVisuals();
            }
          }, 400);
        } else {
          moving.forEach((animation) => animation.cancel());
          clearVisuals();
        }
      };
      settle = end;
      cancelSettle = () => {
        done = true;
        settle = null;
        cancelSettle = null;
        moving.forEach((animation) => animation.cancel());
      };
      if (!moving.length) end();
      else {
        const last = moving[moving.length - 1];
        last.addEventListener("finish", end, { once: true });
        last.addEventListener("cancel", end, { once: true });
      }
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick || event.detail === 0) return;
      clearSuppressClick();
      event.preventDefault();
      event.stopPropagation();
    };
    const onBlur = () => {
      if (!drag && !settle) return;
      drag = null;
      cancelSettle?.();
      clearVisuals();
    };
    surface.addEventListener("click", click, true);
    window.addEventListener("blur", onBlur);
    const unbind = bindTouchGesture(surface, { down, move, up }, window);
    return () => {
      unbind();
      surface.removeEventListener("click", click, true);
      window.removeEventListener("blur", onBlur);
      clearSuppressClick();
      interrupt();
      if (interruptGesture.current === interrupt) interruptGesture.current = null;
      cancelAnimations();
    };
  }, [cancelAnimations, clearVisuals, depth, scrollFor, stripRef]);

  return (
    <div ref={pagerRef} className={`tab-pager ${className}`.trim()} data-at-start={tabs.indexOf(current) <= 0 ? "true" : undefined}>
      {rendered.map((tab) => {
        const pane = paneOf(tab);
        const active = pane === "current";
        return (
          <Activity key={tab} mode={pane ? "visible" : "hidden"}>
            <div
              className={`tab-pager-panel ${panelClassName}`.trim()}
              data-tab={tab}
              {...(pane ? { "data-pane": pane } : {})}
              inert={!active}
              aria-hidden={active ? undefined : true}
              {...(active ? panelProps?.(tab) : {})}
            >
              {render(tab, active)}
            </div>
          </Activity>
        );
      })}
    </div>
  );
}
