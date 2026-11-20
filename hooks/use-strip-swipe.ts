"use client";
import { useEffect, type RefObject } from "react";
import { measureTab } from "@/components/tab-indicator";
import { pagerDecision, rubberBand, swipeVelocity, type SwipeSample } from "@/lib/gestures";

/**
 * X-style sideways swipe between the tabs of a strip (Explore topics, Profile,
 * Bookmarks) on touch screens. Home has its own two-pane pager in hacx.tsx;
 * these strips swap one panel, so the drag moves the current panel with the
 * finger (rubber-banded at the first/last tab), the underline follows between
 * the two labels, and a committed release carries the panel on out (120ms
 * --ease-out fade) and selects the neighbour tab, whose panel slides in from
 * the other side (.strip-swipe-in-left/right, 200ms --ease-out). Vertical scrolling wins unless the gesture is clearly sideways,
 * and starts in the 20px back-swipe edge, on the strip itself or inside a
 * horizontally scrollable element are ignored. Reduced motion: no movement, a
 * committed swipe just switches tabs.
 */
export function useStripSwipe(
  areaRef: RefObject<HTMLElement | null>,
  stripRef: RefObject<HTMLElement | null>,
  /** Panel that moves with the finger; omitted = the swipe area itself. */
  panelSelector?: string,
  /** Re-attach when the swipe area mounts later (e.g. after data loads). */
  mountKey?: unknown,
) {
  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const coarse = matchMedia("(pointer: coarse)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    type Drag = {
      id: number; x: number; y: number; dx: number; locked: boolean | null;
      samples: SwipeSample[]; tabs: HTMLElement[]; current: number; target: number | null;
      panel: HTMLElement | null; from: { x: number; w: number } | null; to: { x: number; w: number } | null;
    };
    let drag: Drag | null = null;

    const excluded = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return true;
      if (target.closest('input,textarea,select,[contenteditable=true],pre,code,[role="tablist"],dialog,.web-sheet-layer,.menu-sheet,.menu-sheet-backdrop,.x-viewer')) return true;
      for (let element: Element | null = target; element && element !== area; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (/(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth) return true;
      }
      return false;
    };
    const indicator = () => stripRef.current?.querySelector<HTMLElement>(".tab-indicator") ?? null;
    const reset = (d: Drag, animate: boolean) => {
      const panel = d.panel;
      if (panel) {
        if (animate && !reduced.matches) {
          panel.style.transition = "transform 220ms var(--ease-sheet)";
          panel.addEventListener("transitionend", () => panel.style.removeProperty("transition"), { once: true });
        }
        panel.style.removeProperty("transform");
        if (!animate) panel.style.removeProperty("transition");
      }
      const line = indicator();
      if (line) {
        line.style.removeProperty("transition");
        line.style.removeProperty("transform");
        line.style.removeProperty("width");
      }
    };

    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !coarse.matches || drag || event.clientX <= 20 || excluded(event.target)) return;
      const strip = stripRef.current;
      if (!strip) return;
      const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
      const current = tabs.findIndex(tab => tab.getAttribute("aria-selected") === "true");
      if (current < 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, locked: null, samples: [{ x: event.clientX, t: event.timeStamp }], tabs, current, target: null, panel: null, from: null, to: null };
    };
    const move = (event: PointerEvent) => {
      const d = drag;
      if (!d || d.id !== event.pointerId) return;
      const dx = event.clientX - d.x, dy = event.clientY - d.y;
      if (d.locked === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        d.locked = Math.abs(dx) > Math.abs(dy) * 1.2;
        if (!d.locked) { drag = null; return; }
        const strip = stripRef.current!;
        d.target = d.current + (dx < 0 ? 1 : -1);
        if (d.target < 0 || d.target >= d.tabs.length) d.target = null;
        d.panel = panelSelector ? area.querySelector<HTMLElement>(panelSelector) : area;
        d.from = measureTab(strip, d.tabs[d.current]);
        d.to = d.target === null ? null : measureTab(strip, d.tabs[d.target]);
        d.panel?.style.removeProperty("transition");
      }
      if (!d.locked) return;
      d.dx = dx;
      d.samples.push({ x: event.clientX, t: event.timeStamp });
      if (d.samples.length > 16) d.samples.shift();
      if (!reduced.matches && d.panel) {
        const x = d.target === null ? rubberBand(dx) : dx;
        d.panel.style.transform = `translate3d(${x}px, 0, 0)`;
      }
      const line = indicator();
      if (line && d.from && d.to) {
        const p = Math.min(1, Math.abs(dx) / innerWidth);
        line.style.transition = "none";
        line.style.transform = `translateX(${d.from.x + (d.to.x - d.from.x) * p}px)`;
        line.style.width = `${d.from.w + (d.to.w - d.from.w) * p}px`;
      }
    };
    const up = (event: PointerEvent) => {
      const d = drag;
      if (!d || d.id !== event.pointerId) return;
      drag = null;
      if (!d.locked) return;
      const width = area.getBoundingClientRect().width || innerWidth;
      const velocity = swipeVelocity(d.samples, event.timeStamp);
      const decision = pagerDecision(d.dx, width, velocity, d.target !== null);
      if (!decision.commit || d.target === null || event.type === "pointercancel") { reset(d, true); return; }
      const tab = d.tabs[d.target];
      const panel = d.panel;
      const swap = () => {
        reset(d, false);
        panel?.style.removeProperty("opacity");
        tab.click();
        // Keep the new tab visible in a scrolling strip (Explore) without
        // scrolling the page vertically.
        const strip = stripRef.current;
        if (strip && strip.scrollWidth > strip.clientWidth) {
          strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: reduced.matches ? "auto" : "smooth" });
        }
        if (reduced.matches) return;
        // The selected panel re-renders in place; slide it in from the side the
        // finger came from once React has committed the new tab.
        requestAnimationFrame(() => {
          const next = panelSelector ? area.querySelector<HTMLElement>(panelSelector) : area;
          if (!next) return;
          const name = decision.dir < 0 ? "strip-swipe-in-left" : "strip-swipe-in-right";
          next.classList.remove("strip-swipe-in-left", "strip-swipe-in-right");
          void next.offsetWidth;
          next.classList.add(name);
          next.addEventListener("animationend", () => next.classList.remove(name), { once: true });
        });
      };
      if (reduced.matches || !panel) { swap(); return; }
      // Continue the outgoing panel from where the finger let go (no snap back
      // to 0 before the swap): a short 120ms --ease-out exit toward the swipe
      // direction while it fades, then the new tab slides in from the other side.
      const exitMs = 120;
      panel.style.transition = `transform ${exitMs}ms var(--ease-out), opacity ${exitMs}ms var(--ease-out)`;
      panel.style.transform = `translate3d(${decision.dir * width * 0.5}px, 0, 0)`;
      panel.style.opacity = "0";
      window.setTimeout(swap, exitMs);
    };
    area.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", up, { passive: true });
    return () => {
      area.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (drag) reset(drag, false);
      drag = null;
    };
  }, [areaRef, stripRef, panelSelector, mountKey]);
}
