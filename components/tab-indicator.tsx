"use client";
import { useLayoutEffect, type RefObject } from "react";

const halfPixel = (value: number) => Math.round(value * 2) / 2;

/** Position of a tab's text inside its strip, in content-box coordinates. */
export function measureTab(strip: HTMLElement, tab: HTMLElement): { x: number; w: number } {
  const label = tab.querySelector<HTMLElement>(".tab-label") ?? tab;
  const labelRect = label.getBoundingClientRect();
  const stripRect = strip.getBoundingClientRect();
  return {
    x: halfPixel(labelRect.left - stripRect.left + strip.scrollLeft),
    w: halfPixel(labelRect.width),
  };
}

// Font loading can change label widths after the first measurement. Do it once
// per strip, not once per selected-tab change, so a tab tap still slides.
const fontsMeasured = new WeakSet<HTMLElement>();

export function useTabIndicator(
  stripRef: RefObject<HTMLElement | null>,
  selectedKey: unknown,
  { reveal = false }: { reveal?: boolean } = {},
) {
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver === "undefined") return;
    let cancelled = false;
    let readyFrame = 0;

    const place = () => {
      const selected = strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!selected) return false;
      const { x, w } = measureTab(strip, selected);
      strip.style.setProperty("--tab-x", `${x}px`);
      strip.style.setProperty("--tab-w", `${w}px`);
      return true;
    };
    const scheduleReady = () => {
      cancelAnimationFrame(readyFrame);
      readyFrame = requestAnimationFrame(() => {
        if (!cancelled) strip.dataset.indicatorReady = "true";
      });
    };
    // Layout/font changes must move the indicator instantly; only a selection
    // change should animate. Dropping data-indicator-ready switches the CSS
    // transition off for this measurement, then it is restored next frame.
    const remeasure = () => {
      delete strip.dataset.indicatorReady;
      place();
      scheduleReady();
    };

    const visible = () => strip.getBoundingClientRect().width > 0;
    // Arrow-key selection can move the active tab outside the strip's scroll
    // box. Reveal it on a selection change only: resize/font remeasures must
    // never scroll a retained or hidden screen.
    const revealSelected = () => {
      if (!reveal || !visible()) return;
      const selected = strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!selected) return;
      const { x, w } = measureTab(strip, selected);
      const left = strip.scrollLeft;
      if (x < left || x + w > left + strip.clientWidth) {
        strip.scrollTo({
          left: x < left ? x - 16 : x + w - strip.clientWidth + 16,
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        });
      }
    };
    place();
    revealSelected();
    if (visible()) {
      if (strip.dataset.indicatorReady !== "true") scheduleReady();
    } else {
      delete strip.dataset.indicatorReady;
    }

    let firstResize = true;
    const observer = new ResizeObserver(() => {
      if (firstResize) { firstResize = false; return; }
      if (!cancelled && visible()) remeasure();
    });
    observer.observe(strip);
    if (document.fonts && !fontsMeasured.has(strip)) {
      void document.fonts.ready.then(() => {
        if (cancelled || fontsMeasured.has(strip) || !visible()) return;
        fontsMeasured.add(strip);
        remeasure();
      });
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(readyFrame);
      observer.disconnect();
    };
  }, [stripRef, selectedKey, reveal]);
}
