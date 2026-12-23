"use client";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Info, LogIn, LogOut, MessageSquare, Moon, Settings, Sun, UserRound, X } from "lucide-react";
import { Avatar } from "@/components/common";
import type { View, Preferences } from "@/lib/client";
import { shouldCloseDrawer } from "@/lib/gestures";

type Props = {
  open: boolean;
  user: { id: string } | null;
  prefs: Preferences;
  close: () => void;
  nav: (view: View) => void;
  login: () => void;
  logout: () => void;
  feedback: () => void;
  update: (prefs: Partial<Preferences>) => void;
  returnFocus: React.RefObject<HTMLButtonElement | null>;
};

export function SideDrawer({ open, user, prefs, close, nav, login, logout, feedback, update, returnFocus }: Props) {
  const panel = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
    else if (mounted) {
      const timer = window.setTimeout(() => setMounted(false), 200);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted]);
  type Sample = { x: number; t: number };
  const swipe = useRef<{ id: number; start: number; samples: Sample[] } | null>(null);
  const layer = () => panel.current?.parentElement ?? null;
  const clearSwipe = () => {
    panel.current?.classList.remove("is-swiping");
    panel.current?.style.removeProperty("--drawer-swipe");
    layer()?.classList.remove("is-swiping");
    layer()?.style.removeProperty("--drawer-progress");
    swipe.current = null;
  };
  // Release speed from the last ~80ms of pointer samples (positive leftward).
  const releaseVelocity = (samples: Sample[]) => {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 1; i >= 0; i--) {
      if (last.t - samples[i].t > 80) break;
      first = samples[i];
    }
    return Math.max(0, (first.x - last.x) / Math.max(1, last.t - first.t));
  };
  useEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || event.clientX > (panel.current?.offsetWidth ?? 0)) return;
      swipe.current = { id: event.pointerId, start: event.clientX, samples: [{ x: event.clientX, t: event.timeStamp }] };
    };
    const move = (event: PointerEvent) => {
      const state = swipe.current;
      if (state?.id !== event.pointerId) return;
      const width = panel.current?.offsetWidth ?? 0;
      const delta = Math.max(-width, Math.min(0, event.clientX - state.start));
      state.samples.push({ x: event.clientX, t: event.timeStamp });
      while (state.samples.length > 2 && state.samples[0].t < event.timeStamp - 80) state.samples.shift();
      panel.current?.classList.add("is-swiping");
      panel.current?.style.setProperty("--drawer-swipe", `${delta}px`);
      layer()?.classList.add("is-swiping");
      layer()?.style.setProperty("--drawer-progress", String(width > 0 ? Math.max(0, 1 - Math.abs(delta) / width) : 1));
    };
    const end = (event: PointerEvent) => {
      const state = swipe.current;
      if (state?.id !== event.pointerId) return;
      const width = panel.current?.offsetWidth ?? 0;
      const distance = state.start - event.clientX;
      const velocity = releaseVelocity([...state.samples, { x: event.clientX, t: event.timeStamp }]);
      clearSwipe();
      if (shouldCloseDrawer(distance, width, velocity)) close();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", end, true);
    document.addEventListener("pointercancel", clearSwipe, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", end, true);
      document.removeEventListener("pointercancel", clearSwipe, true);
      clearSwipe();
    };
  }, [open, close]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const focusTarget = returnFocus.current;
    panel.current?.querySelector<HTMLElement>("nav button")?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      if (event.key !== "Tab" || !panel.current) return;
      const buttons = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!buttons.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      if (previous && !document.querySelector("dialog[open]")) focusTarget?.focus();
    };
  }, [open, mounted, close, returnFocus]);
  if (!mounted) return null;
  const go = (view: View) => { close(); nav(view); };
  const theme = prefs.theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : prefs.theme === "dark";
  return <div className={`side-drawer-layer${open ? " is-open" : " is-closing"}`} aria-hidden={!open}>
    <button className="side-drawer-scrim" aria-label="Close menu" onClick={close} />
    <aside className="side-drawer" inert={!open} role="dialog" aria-modal="true" aria-label="Account menu" ref={panel}>
      <button className="side-drawer-close" aria-label="Close menu" onClick={close}><X size={21} /></button>
      <div className="drawer-account">{user ? <><Avatar name={user.id} size={40} /><strong>{user.id}</strong><span>@{user.id}</span></> : <button className="drawer-sign-in" onPointerDown={() => { void import("@/components/dialogs"); }} onClick={() => { close(); login(); }}><LogIn size={20} />Sign in</button>}</div>
      <nav aria-label="Account menu">
        <button onPointerDown={() => { if (!user) void import("@/components/dialogs"); }} onClick={() => user ? go({ screen: "profile", name: user.id }) : (close(), login())}><UserRound />Profile</button>
        <button onClick={() => go({ screen: "bookmarks" })}><Bookmark />Bookmarks</button>
        <button onPointerDown={() => { void import("@/components/settings"); }} onClick={() => go({ screen: "settings" })}><Settings />Settings</button>
        <button onPointerDown={() => { void import("@/components/settings"); }} onClick={() => go({ screen: "about" })}><Info />About</button>
        <button onPointerDown={() => { void import("@/components/feedback-dialog"); }} onClick={() => { close(); feedback(); }}><MessageSquare />Feedback</button>
      </nav>
      <div className="drawer-bottom">
        <button className="drawer-theme" aria-label={`Switch to ${theme ? "light" : "dark"} theme`} onClick={() => update({ theme: theme ? "light" : "dark" })}>{theme ? <Sun /> : <Moon />}</button>
        {user ? <button onClick={() => { close(); logout(); }}><LogOut />Sign out</button> : null}
      </div>
    </aside>
  </div>;
}
