"use client";
import { useState, type ReactNode } from "react";
import type { View } from "@/lib/client";
import { retainScreens, screenKey } from "@/lib/screen-cache";

export function ScreenCache({
  view,
  children,
}: {
  view: View;
  children: (view: View, active: boolean) => ReactNode;
}) {
  const [screens, setScreens] = useState<View[]>([view]);
  const last = screens[screens.length - 1];
  let retained = screens;
  if (screenKey(last) !== screenKey(view) || last.q !== view.q) {
    retained = retainScreens(screens, view);
    setScreens(retained);
  }
  return retained.map((screen) => {
    const key = screenKey(screen), active = key === screenKey(view);
    return (
      <div key={key} data-screen={key} hidden={!active} className="screen-enter">
        {children(screen, active)}
      </div>
    );
  });
}
