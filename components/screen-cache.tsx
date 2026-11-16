"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { View } from "@/lib/client";
import { retainScreens, screenKey } from "@/lib/screen-cache";
import { screenDirection } from "@/lib/motion";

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
  const direction = useRef<"push" | "pop" | "neutral">("push");
  const key = screenKey(view);
  if (previousKey.current !== key) {
    direction.current = screenDirection(previousKey.current, key, screens.map(screenKey));
    setOutgoing(previousKey.current);
    previousKey.current = key;
  }
  useEffect(() => {
    if (!outgoing) return;
    const timer = window.setTimeout(() => setOutgoing(null), 360);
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
    return (
      <div key={key} data-screen={key} data-direction={direction.current} data-active={active} data-outgoing={outgoing === key} data-previous={previous} aria-hidden={!active} inert={!active} hidden={!active && outgoing !== key && !previous} className="screen-motion">
        {children(screen, active)}
      </div>
    );
  });
}
