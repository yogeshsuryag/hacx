"use client";
import { useEffect } from "react";

// The head bootstrap marks the first standalone load of the session with
// `hacx-first-load`. CSS paints the splash before hydration; JS immediately
// disarms the fallback keyframe (.hacx-splash-armed) so the exit opacity
// transition runs freely on the GPU compositor. Once an article renders (plus a
// short coyote settle grace so images/typography commit underneath), handoff
// targets the solid-orange hold window (~80% of the 580ms loop) and removes
// `#hacx-splash` cleanly on `transitionend`.
const LOOP_MS = 580;
const HOLD_RATIO = 0.8;
const COYOTE_MS = 90;
const FADE_MS = 240;
const REDUCED_FADE_MS = 150;
const CAP_LOOPS = 3;

function splashOrigin(el: Element) {
  const clip = el.querySelector(".hacx-clip-slash, .hacx-clip-backslash");
  const start = clip?.getAnimations?.()[0]?.startTime;
  if (typeof start === "number") return start;
  const paint = performance.getEntriesByType("paint")[0];
  return paint?.startTime ?? 0;
}

function loopEnd(origin: number, earliest: number) {
  const minTime = origin + HOLD_RATIO * LOOP_MS;
  const target = Math.max(earliest, minTime);
  const cycles = Math.max(0, Math.ceil((target - origin) / LOOP_MS - HOLD_RATIO - 1e-9));
  return origin + (cycles + HOLD_RATIO) * LOOP_MS;
}

export function SplashHandoff() {
  useEffect(() => {
    const el = document.getElementById("hacx-splash");
    if (!el) return;
    if (!document.documentElement.classList.contains("hacx-first-load")) return;

    // Disarm the CSS fallback cap immediately so .hacx-splash-hide can transition opacity.
    el.classList.add("hacx-splash-armed");

    let observer: MutationObserver | undefined;
    let hideTimer = 0;
    let capTimer = 0;
    let doneTimer = 0;
    let rafId = 0;
    let done = false;
    let armed = false;
    const origin = splashOrigin(el);

    const removeEndListener = () => {
      el.removeEventListener("transitionend", onTransitionEnd);
    };
    const finish = () => {
      if (done) return;
      done = true;
      observer?.disconnect();
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      window.clearTimeout(doneTimer);
      removeEndListener();
      el.remove();
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === el && event.propertyName === "opacity") finish();
    };
    const hide = () => {
      if (done || el.classList.contains("hacx-splash-hide")) return;
      observer?.disconnect();
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const fadeMs = reduced ? REDUCED_FADE_MS : FADE_MS;
      rafId = window.requestAnimationFrame(() => {
        if (done || el.classList.contains("hacx-splash-hide")) return;
        el.addEventListener("transitionend", onTransitionEnd);
        el.classList.add("hacx-splash-hide");
        doneTimer = window.setTimeout(finish, fadeMs + 120);
      });
    };
    const armHide = (dynamicReady: boolean) => {
      if (done || armed) return;
      armed = true;
      const now = performance.now();
      const earliest = dynamicReady ? now + COYOTE_MS : now;
      const delay = Math.max(0, loopEnd(origin, earliest) - now);
      hideTimer = window.setTimeout(hide, delay);
    };
    const ready = () => Boolean(document.querySelector('.screen-motion[data-active="true"] article'));

    if (ready()) armHide(false);
    else {
      observer = new MutationObserver(() => {
        if (ready()) armHide(true);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    capTimer = window.setTimeout(
      hide,
      Math.max(0, origin + (CAP_LOOPS - 1 + HOLD_RATIO) * LOOP_MS - performance.now()),
    );

    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      window.clearTimeout(doneTimer);
      removeEndListener();
    };
  }, []);
  return null;
}
