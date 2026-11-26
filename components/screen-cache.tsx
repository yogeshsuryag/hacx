"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { View } from "@/lib/client";
import { retainScreens, screenKey } from "@/lib/screen-cache";
import { screenDirection, outgoingHoldMs, type ScreenDirection } from "@/lib/motion";

export function ScreenCache({
  view,
  children,
}: {
  view: View;
  children: (view: View, active: boolean) => ReactNode;
}) {
  const [screens, setScreens] = useState<View[]>([view]);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const previousKey = useRef(screenKey(view));
  // Start with no direction: the initial render (and every remount, e.g. when
  // the signed-in identity arrives) must not animate. A real key change below
  // is the only thing that sets push/pop/neutral.
  const direction = useRef<"push" | "pop" | "neutral" | "none">("none");
  // r22: the outgoing screen is taken out of flow at the top of the column;
  // keep it where the reader was looking (its scroll offset) while it
  // slides, instead of jumping to its top for the length of the transition.
  const outgoingTop = useRef(0);
  const key = screenKey(view);
  if (previousKey.current !== key) {
    outgoingTop.current = typeof window === "undefined" ? 0 : window.scrollY;
    direction.current = screenDirection(previousKey.current, key, screens.map(screenKey));
    setOutgoing(previousKey.current);
    previousKey.current = key;
  }
  // The outgoing screen sits at the column top while the window scroll moves
  // to the incoming screen's position; offset it by the difference on every
  // scroll so it stays exactly where the reader left it.
  useLayoutEffect(() => {
    if (!outgoing) return;
    const node = document.querySelector<HTMLElement>(`.screen-motion[data-outgoing="true"][data-screen="${CSS.escape(outgoing)}"]`);
    if (!node) return;
    const place = () => { node.style.top = `${window.scrollY - outgoingTop.current}px`; };
    place();
    addEventListener("scroll", place, { passive: true });
    return () => { removeEventListener("scroll", place); node.style.removeProperty("top"); };
  }, [outgoing]);
  // A finished swipe-back marks the revealed screen data-swipe-settle so it
  // skips the button-back parallax. Drop the mark once another screen is
  // active; clearing it on a screen still at rest would replay the animation.
  useLayoutEffect(() => {
    document.querySelectorAll<HTMLElement>(".screen-motion[data-swipe-settle]").forEach(node => {
      if (node.dataset.screen !== key) delete node.dataset.swipeSettle;
    });
  }, [key]);
  useEffect(() => {
    if (!outgoing) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Hold the outgoing absolute screen a little longer than its ROUND4
    // animation (200ms push/back, 50ms tab cut) so it is never dropped back into
    // flow before its keyframes finish. See outgoingHoldMs in lib/motion.ts.
    const hold: ScreenDirection = direction.current === "none" ? "neutral" : direction.current;
    const duration = reduced ? 0 : outgoingHoldMs(hold);
    const timer = window.setTimeout(() => setOutgoing(null), duration);
    return () => window.clearTimeout(timer);
  }, [key, outgoing]);
  const last = screens[screens.length - 1];
  let retained = screens;
  if (screenKey(last) !== screenKey(view) || last.q !== view.q || last.feed !== view.feed || last.type !== view.type || last.sort !== view.sort || last.period !== view.period) {
    retained = retainScreens(screens, view);
    setScreens(retained);
  }
  const previousScreenKey = retained.length > 1 ? screenKey(retained[retained.length - 2]) : null;
  return retained.map((screen) => {
    const key = screenKey(screen), active = key === screenKey(view), previous = key === previousScreenKey;
    // Only the outgoing screen gets will-change: the active one is composited
    // by its animation already, and will-change would make it a containing
    // block for the fixed reply pill during the transition.
    const animating = Boolean(outgoing) && outgoing === key;
    return (
      <div key={key} data-screen={key} data-direction={direction.current} data-active={active} data-outgoing={outgoing === key} data-previous={previous} data-animating={animating} aria-hidden={!active} inert={!active} hidden={!active && outgoing !== key && !previous} className="screen-motion">
        {children(screen, active)}
      </div>
    );
  });
}
