"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

type Options = {
  /** Tab ids in slot order, matching the buttons inside the nav. */
  ids: readonly string[];
  activeIndex: number;
  /** Same path a tap takes: the extracted mobile-nav selectTab. */
  onSelect: (id: string) => void;
};

type Sample = { x: number; t: number };

type Drag = {
  pointerId: number;
  startX: number;
  startY: number;
  startIndicatorX: number;
  slot: number;
  x: number;
  preview: number;
  samples: Sample[];
  moved: boolean;
  velocity: number;
  lastMoveT: number;
};

type Settle = { finish: () => void; cancel: () => void };

const SLOP = 8;
const FLICK = 0.5; // px per ms
const SETTLE_MS = 260;
const SETTLE_EASE = "cubic-bezier(.34,1.3,.64,1)";
// A pause longer than this before release means the finger stopped; the last
// movement's speed no longer counts as a flick. Generous enough for the input
// latency of a touch harness.
const RELEASE_IDLE_MS = 200;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function tabButtons(nav: HTMLElement) {
  return [...nav.querySelectorAll<HTMLElement>("button")];
}

function slotWidth(nav: HTMLElement, count: number) {
  const buttons = tabButtons(nav);
  if (buttons.length >= 2) {
    const gap = buttons[1].getBoundingClientRect().left - buttons[0].getBoundingClientRect().left;
    if (gap > 10) return gap;
  }
  return nav.clientWidth / Math.max(1, count);
}

function indicatorTranslate(indicator: HTMLElement) {
  const transform = getComputedStyle(indicator).transform;
  return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m41;
}

/** Signed speed in px/ms over the tail of the recent sample window. */
function flickVelocity(samples: Sample[]) {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = samples[samples.length - 2];
  for (const sample of samples) {
    if (last.t - sample.t <= 100) {
      first = sample;
      break;
    }
  }
  // A floor keeps a genuinely fast two-sample flick fast without dividing by ~0.
  const dt = Math.max(8, last.t - first.t);
  return (last.x - first.x) / dt;
}

/**
 * iOS-style drag slider for the mobile bottom nav. Touch/pen only: the selected
 * lens is what moves, touch-down never moves it, horizontal intent past a small
 * slop starts the drag, the finger previews the tab under it, and release
 * springs from the live position to one slot (plus one for a fast flick).
 * Mouse, collapsed chrome and vertical scrolling are left completely alone.
 */
export function useNavDrag({ ids, activeIndex, onSelect }: Options) {
  const ref = useRef<HTMLElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const settle = useRef<Settle | null>(null);
  const selectedIndex = useRef(activeIndex);
  const suppressClick = useRef<(() => void) | null>(null);
  const idsRef = useRef(ids);
  const onSelectRef = useRef(onSelect);

  useLayoutEffect(() => {
    idsRef.current = ids;
    onSelectRef.current = onSelect;
  }, [ids, onSelect]);

  useEffect(() => {
    if (!drag.current && !settle.current) selectedIndex.current = activeIndex;
  }, [activeIndex]);

  const setPreview = useCallback((nav: HTMLElement, index: number) => {
    tabButtons(nav).forEach((button, i) => {
      if (i === index) button.setAttribute("data-preview", "");
      else button.removeAttribute("data-preview");
    });
  }, []);

  const clearDrag = useCallback((nav: HTMLElement) => {
    nav.classList.remove("nav-dragging");
    nav.style.removeProperty("--nav-drag-x");
    nav.style.removeProperty("--nav-drag-stretch");
    setPreview(nav, -1);
  }, [setPreview]);

  useEffect(() => () => {
    settle.current?.cancel();
    suppressClick.current?.();
  }, []);

  // A native capture listener on the nav runs before React's delegated onClick
  // at the root, so the click that follows a drag cannot navigate a second time.
  // It removes itself after one click; a later tap is unaffected.
  const armClickSuppression = useCallback((nav: HTMLElement) => {
    suppressClick.current?.();
    const handler = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      cleanup();
    };
    const cleanup = () => {
      nav.removeEventListener("click", handler, true);
      clearTimeout(timer);
      if (suppressClick.current === cleanup) suppressClick.current = null;
    };
    const timer = setTimeout(cleanup, 400);
    suppressClick.current = cleanup;
    nav.addEventListener("click", handler, true);
  }, []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (document.documentElement.dataset.chrome === "hidden") return;
    if (drag.current) return;
    settle.current?.finish();
    const nav = ref.current;
    const indicator = nav?.querySelector<HTMLElement>(".nav-indicator");
    if (!nav || !indicator) return;
    // The global page-swipe listener lives on window; a nav gesture is not a
    // page swipe, so keep it from ever starting one.
    event.stopPropagation();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startIndicatorX: indicatorTranslate(indicator),
      slot: slotWidth(nav, ids.length),
      x: 0,
      preview: -1,
      samples: [{ x: event.clientX, t: performance.now() }],
      moved: false,
      velocity: 0,
      lastMoveT: 0,
    };
  }, [ids.length]);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    const nav = ref.current;
    if (!nav) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (Math.abs(dx) > SLOP || Math.abs(dy) > SLOP) state.moved = true;
    const dragging = nav.classList.contains("nav-dragging");
    if (!dragging) {
      // Vertical intent wins: leave the page scroll (touch-action: pan-y) and
      // the tap path untouched.
      if (Math.abs(dx) <= SLOP || Math.abs(dx) <= Math.abs(dy)) return;
      try { nav.setPointerCapture(event.pointerId); } catch { /* pointer ended */ }
      nav.classList.add("nav-dragging");
    }

    state.x = clamp(state.startIndicatorX + dx, 0, (ids.length - 1) * state.slot);
    const now = performance.now();
    state.samples.push({ x: event.clientX, t: now });
    while (state.samples.length > 2 && now - state.samples[0].t > 120) state.samples.shift();
    state.velocity = flickVelocity(state.samples);
    state.lastMoveT = now;

    nav.style.setProperty("--nav-drag-x", `${state.x}px`);
    // Subtle speed stretch, capped well below the old 1.45 keyframe peak.
    const stretch = Math.min(0.1, Math.abs(state.velocity) * 0.02);
    nav.style.setProperty("--nav-drag-stretch", stretch.toFixed(3));

    const preview = clamp(Math.round(state.x / state.slot), 0, ids.length - 1);
    if (preview !== state.preview) {
      state.preview = preview;
      setPreview(nav, preview);
      navigator.vibrate?.(8);
      if (!reducedMotion()) {
        nav.querySelector<HTMLElement>(".nav-indicator-fill")?.animate(
          [{ transform: "scaleX(1)" }, { transform: "scaleX(1.08)" }, { transform: "scaleX(1)" }],
          { duration: 140, easing: "ease-out" },
        );
      }
    }
  }, [ids.length, setPreview]);

  const finishDrag = useCallback((pointerId: number) => {
    const state = drag.current;
    if (!state || pointerId !== state.pointerId) return;
    drag.current = null;
    const nav = ref.current;
    if (!nav) return;
    try { nav.releasePointerCapture(pointerId); } catch { /* already released */ }
    const dragging = nav.classList.contains("nav-dragging");
    if (!dragging) {
      // A vertical swipe can still synthesize a click; do not let it tap a tab.
      if (state.moved) armClickSuppression(nav);
      return;
    }
    armClickSuppression(nav);

    // Use the speed of the last movement, not a zero-delta sample from the
    // release itself, which would dilute a quick flick. A pause before release
    // means the finger was no longer moving and carries no extra slot.
    const currentIds = idsRef.current;
    const velocity = performance.now() - state.lastMoveT > RELEASE_IDLE_MS ? 0 : state.velocity;
    let target = clamp(Math.round(state.x / state.slot), 0, currentIds.length - 1);
    // A short flick advances the lens. When a drag has crossed multiple
    // slots the highlighted destination is deliberate, even on a wide phone.
    const travel = Math.abs(state.x - state.startIndicatorX);
    if (travel < state.slot * 1.5 && Math.abs(velocity) > FLICK) {
      target = clamp(target + (velocity > 0 ? 1 : -1), 0, currentIds.length - 1);
    }
    const from = state.x;
    const to = target * state.slot;
    const indicator = nav.querySelector<HTMLElement>(".nav-indicator");
    setPreview(nav, target);
    nav.classList.remove("nav-dragging");
    nav.classList.add("nav-settling");
    // Keep the CSS transform at the landing slot until React commits --nav-i.
    nav.style.setProperty("--nav-drag-x", `${to}px`);
    nav.style.setProperty("--nav-drag-stretch", "0");

    let animation: Animation | null = null;
    let raf = 0;
    const cleanup = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      animation?.cancel();
      animation = null;
      settle.current = null;
      nav.classList.remove("nav-settling");
      nav.style.removeProperty("--nav-drag-x");
      nav.style.removeProperty("--nav-drag-stretch");
      setPreview(nav, -1);
    };
    const finish = () => {
      cleanup();
      const changed = target !== selectedIndex.current;
      selectedIndex.current = target;
      if (changed) onSelectRef.current(currentIds[target]);
    };
    const cancel = () => {
      cleanup();
    };
    const current: Settle = { finish, cancel };
    settle.current = current;
    const finishIfCurrent = () => {
      raf = 0;
      if (settle.current === current) current.finish();
    };

    if (reducedMotion() || !indicator) {
      raf = requestAnimationFrame(finishIfCurrent);
      return;
    }
    animation = indicator.animate(
      [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }],
      { duration: SETTLE_MS, easing: SETTLE_EASE, fill: "forwards" },
    );
    animation.onfinish = () => { raf = requestAnimationFrame(finishIfCurrent); };
    animation.oncancel = finishIfCurrent;
  }, [armClickSuppression, setPreview]);

  const cancelDrag = useCallback((pointerId?: number) => {
    const state = drag.current;
    if (!state || (pointerId !== undefined && pointerId !== state.pointerId)) return;
    drag.current = null;
    const nav = ref.current;
    if (!nav) return;
    try { nav.releasePointerCapture(state.pointerId); } catch { /* already released */ }
    if (!nav.classList.contains("nav-dragging")) return;
    clearDrag(nav);
  }, [clearDrag]);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    finishDrag(event.pointerId);
  }, [finishDrag]);

  const onPointerCancel = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    cancelDrag(event.pointerId);
  }, [cancelDrag]);

  useEffect(() => {
    const onWindowUp = (event: PointerEvent) => finishDrag(event.pointerId);
    const onWindowCancel = (event: PointerEvent) => cancelDrag(event.pointerId);
    const onBlur = () => cancelDrag();
    const nav = ref.current;
    const onLostCapture = (event: PointerEvent) => {
      // Moving implicit touch capture from a button to the island also emits
      // a bubbling loss on the button. Only the island losing capture ends a drag.
      if (event.target === nav) cancelDrag(event.pointerId);
    };
    window.addEventListener("pointerup", onWindowUp);
    window.addEventListener("pointercancel", onWindowCancel);
    window.addEventListener("blur", onBlur);
    nav?.addEventListener("lostpointercapture", onLostCapture);
    return () => {
      window.removeEventListener("pointerup", onWindowUp);
      window.removeEventListener("pointercancel", onWindowCancel);
      window.removeEventListener("blur", onBlur);
      nav?.removeEventListener("lostpointercapture", onLostCapture);
    };
  }, [cancelDrag, finishDrag]);

  return { ref, onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}
