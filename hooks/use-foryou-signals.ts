"use client";

import { useEffect, type RefObject } from "react";
import { trackSignal } from "@/lib/foryou/client";
import type { Item } from "@/lib/hn";

/**
 * For you reading signals for one feed card. Disabled everywhere except the
 * For you feed (and never in the detail view). A card must be at least 60%
 * visible before its time counts; leaving that state records either a dwell
 * (8s+) or a quick skip (fully seen for under a second, then scrolled past).
 */
export function useForYouDwell(ref: RefObject<HTMLElement | null>, item: Item, enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const node = ref.current;
    if (!node) return;
    let visible = false;
    let startedAt = 0;
    let startedScroll = 0;
    let fullySeen = false;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      const ratio = entry.intersectionRatio;
      if (ratio >= 0.99) fullySeen = true;
      if (ratio >= 0.6) {
        if (!visible) {
          visible = true;
          startedAt = Date.now();
          startedScroll = window.scrollY;
        }
        return;
      }
      if (!visible) return;
      visible = false;
      const ms = Date.now() - startedAt;
      if (ms >= 8000) {
        trackSignal(item, "dwell", { dwellMs: ms });
      } else if (fullySeen && ms < 1000 && window.scrollY > startedScroll) {
        trackSignal(item, "quick_skip");
      }
      fullySeen = false;
    }, { threshold: [0, 0.6] });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, item.id, ref]);
}
