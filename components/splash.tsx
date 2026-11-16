"use client";
import { useEffect } from "react";

// Hands the standalone cold-start splash off to the app: fade it as soon as
// the first feed article exists. The CSS hard cap still wins if this never
// runs (e.g. JavaScript disabled or a slow/hung bundle).
export function SplashHandoff() {
  useEffect(() => {
    const el = document.getElementById("hacx-splash");
    if (!el) return;
    let observer: MutationObserver | undefined;
    let hideTimer = 0;
    const ready = () =>
      Boolean(
        document.querySelector('.screen-motion[data-active="true"] article'),
      );
    const hide = () => {
      if (el.classList.contains("hacx-splash-hide")) return;
      observer?.disconnect();
      el.classList.add("hacx-splash-hide");
      hideTimer = window.setTimeout(
        () => el.classList.add("hacx-splash-done"),
        220,
      );
    };
    if (ready()) hide();
    else {
      observer = new MutationObserver(() => {
        if (ready()) hide();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      observer?.disconnect();
      window.clearTimeout(hideTimer);
    };
  }, []);
  return null;
}
