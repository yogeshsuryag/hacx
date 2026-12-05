"use client";
import { useEffect } from "react";

// The head bootstrap marks the first standalone load of the session with
// `hacx-first-load`. CSS paints the splash before hydration; this handoff
// waits until the first feed article exists, then holds through at least one
// full 490ms loader loop from first paint and until the current loop ends,
// so the 150ms fade never cuts a stroke mid-fill. A cap at three loops
// still fades on a loop boundary if content never arrives or JS is slow.
const LOOP_MS = 490;
const FADE_MS = 160;
const CAP_LOOPS = 3;

function splashOrigin(el: Element) {
  const clip = el.querySelector(".hacx-clip-slash, .hacx-clip-backslash");
  const start = clip?.getAnimations?.()[0]?.startTime;
  if (typeof start === "number") return start;
  const paint = performance.getEntriesByType("paint")[0];
  return paint?.startTime ?? 0;
}

function loopEnd(origin: number, now: number) {
  const held = Math.max(Math.max(0, now - origin), LOOP_MS);
  return origin + Math.ceil(held / LOOP_MS - 1e-9) * LOOP_MS;
}

export function SplashHandoff() {
  useEffect(() => {
    const el = document.getElementById("hacx-splash");
    if (!el) return;
    if (!document.documentElement.classList.contains("hacx-first-load")) return;

    let observer: MutationObserver | undefined;
    let hideTimer = 0;
    let capTimer = 0;
    let doneTimer = 0;
    let done = false;
    let armed = false;
    const origin = splashOrigin(el);

    const finish = () => {
      if (done) return;
      done = true;
      observer?.disconnect();
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      window.clearTimeout(doneTimer);
      el.remove();
    };
    const hide = () => {
      if (done || el.classList.contains("hacx-splash-hide")) return;
      observer?.disconnect();
      el.classList.add("hacx-splash-hide");
      doneTimer = window.setTimeout(finish, FADE_MS);
    };
    const armHide = () => {
      if (done || armed) return;
      armed = true;
      hideTimer = window.setTimeout(hide, Math.max(0, loopEnd(origin, performance.now()) - performance.now()));
    };
    const ready = () => Boolean(document.querySelector('.screen-motion[data-active="true"] article'));

    if (ready()) armHide();
    else {
      observer = new MutationObserver(() => {
        if (ready()) armHide();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    capTimer = window.setTimeout(hide, Math.max(0, origin + CAP_LOOPS * LOOP_MS - performance.now()));

    return () => {
      observer?.disconnect();
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);
  return null;
}
