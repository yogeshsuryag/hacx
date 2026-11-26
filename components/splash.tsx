"use client";
import { useEffect } from "react";

// The head bootstrap marks the first standalone load of the session with
// `hacx-first-load`. CSS paints the splash before hydration; this handoff only
// shortens it once the first feed article exists. A hard cap removes it at
// 1000ms from navigation start even if content never arrives or JS is slow.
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
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      doneTimer = window.setTimeout(finish, reduced ? 160 : 410);
    };
    const ready = () => Boolean(document.querySelector('.screen-motion[data-active="true"] article'));

    if (ready()) hide();
    else {
      observer = new MutationObserver(() => {
        if (ready()) hide();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    // Begin the 400ms zoom reveal by 600ms so the hand-off completes at 1s.
    const toHide = Math.max(0, 600 - performance.now());
    hideTimer = window.setTimeout(hide, toHide);
    const toCap = Math.max(0, 1000 - performance.now());
    capTimer = window.setTimeout(finish, toCap);

    return () => {
      observer?.disconnect();
      window.clearTimeout(hideTimer);
      window.clearTimeout(capTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);
  return null;
}
