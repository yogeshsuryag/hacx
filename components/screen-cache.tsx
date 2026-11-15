"use client";
import { useRef, useState, type ReactNode } from "react";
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
  const previousKey = useRef(screenKey(view));
  const direction = useRef<"push" | "pop" | "neutral">("push");
  const key = screenKey(view);
  if (previousKey.current !== key) {
    direction.current = screenDirection(previousKey.current, key, screens.map(screenKey));
    previousKey.current = key;
  }
  const last = screens[screens.length - 1];
  let retained = screens;
  if (screenKey(last) !== screenKey(view) || last.q !== view.q || last.feed !== view.feed || last.type !== view.type || last.sort !== view.sort || last.period !== view.period) {
    retained = retainScreens(screens, view);
    setScreens(retained);
  }
  return retained.map((screen) => {
    const key = screenKey(screen), active = key === screenKey(view);
    return (
      <div key={key} data-screen={key} data-direction={direction.current} hidden={!active} className="screen-motion">
        {children(screen, active)}
      </div>
    );
  });
}
