"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps a mobile bottom-sheet dialog sized to the visual viewport while the
 * on-screen keyboard is open. `--vv-height` is the space actually available to
 * the sheet and `--vv-offset` is the keyboard height the sheet must clear.
 * The composer dialog and the desktop centred dialog keep their own sizing.
 */
export function useVisualViewport(active: boolean, onViewportChange?: () => void) {
  const onChange = useRef(onViewportChange);
  onChange.current = onViewportChange;

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const mobile = window.matchMedia("(max-width: 600px)");
    const viewport = window.visualViewport;
    let dialog: HTMLElement | null = null;
    let frame = 0;

    const clear = () => {
      dialog?.style.removeProperty("--vv-height");
      dialog?.style.removeProperty("--vv-offset");
    };
    const sync = () => {
      if (!mobile.matches) {
        clear();
        return;
      }
      const el = dialog ?? document.querySelector<HTMLElement>("dialog.dialog:not(.composer-dialog)[open]");
      if (!el) return;
      dialog = el;
      const height = viewport?.height ?? window.innerHeight;
      const offset = Math.max(0, window.innerHeight - height - (viewport?.offsetTop ?? 0));
      el.style.setProperty("--vv-height", `${height}px`);
      el.style.setProperty("--vv-offset", `${offset}px`);
    };
    const resized = () => {
      sync();
      onChange.current?.();
    };

    sync();
    // Dialog opens in a child layout effect; retry once if it was not open yet.
    if (!dialog) frame = requestAnimationFrame(sync);
    viewport?.addEventListener("resize", resized);
    viewport?.addEventListener("scroll", resized);
    window.addEventListener("resize", sync);
    mobile.addEventListener("change", sync);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", resized);
      viewport?.removeEventListener("scroll", resized);
      window.removeEventListener("resize", sync);
      mobile.removeEventListener("change", sync);
      clear();
    };
  }, [active]);
}
