"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  const key = screenKey(view);
  if (previousKey.current !== key) {
    direction.current = screenDirection(previousKey.current, key, screens.map(screenKey));
    setOutgoing(previousKey.current);
    previousKey.current = key;
  }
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
