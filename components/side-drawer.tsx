"use client";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Info, LogIn, LogOut, Moon, Settings, Sun, UserRound, X } from "lucide-react";
import { Avatar } from "@/components/common";
import type { View, Preferences } from "@/lib/client";

type Props = {
  open: boolean;
  user: { id: string } | null;
  prefs: Preferences;
  close: () => void;
  nav: (view: View) => void;
  login: () => void;
  logout: () => void;
  update: (prefs: Partial<Preferences>) => void;
  returnFocus: React.RefObject<HTMLButtonElement | null>;
};

export function SideDrawer({ open, user, prefs, close, nav, login, logout, update, returnFocus }: Props) {
  const panel = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
    else if (mounted) {
      const timer = window.setTimeout(() => setMounted(false), 200);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted]);
  const swipeStart = useRef<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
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
    return () => { document.removeEventListener("keydown", keydown); if (previous) returnFocus.current?.focus(); };
  }, [open, mounted, close, returnFocus]);
  if (!mounted) return null;
  const go = (view: View) => { close(); nav(view); };
  const theme = prefs.theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : prefs.theme === "dark";
  return <div className={`side-drawer-layer${open ? " is-open" : " is-closing"}`} aria-hidden={!open}>
    <button className="side-drawer-scrim" aria-label="Close menu" onClick={close} />
    <aside className="side-drawer" inert={!open} role="dialog" aria-modal="true" aria-label="Account menu" ref={panel} onTouchStart={event => { swipeStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={event => { const start = swipeStart.current; swipeStart.current = null; if (start !== null && start - (event.changedTouches[0]?.clientX ?? start) > 60) close(); }}>
      <button className="side-drawer-close" aria-label="Close menu" onClick={close}><X size={21} /></button>
      <div className="drawer-account">{user ? <><Avatar name={user.id} size={40} /><strong>{user.id}</strong><span>@{user.id}</span></> : <button className="drawer-sign-in" onClick={() => { close(); login(); }}><LogIn size={20} />Sign in</button>}</div>
      <nav aria-label="Account menu">
        <button onClick={() => user ? go({ screen: "profile", name: user.id }) : (close(), login())}><UserRound />Profile</button>
        <button onClick={() => go({ screen: "bookmarks" })}><Bookmark />Bookmarks</button>
        <button onClick={() => go({ screen: "settings" })}><Settings />Settings</button>
        <button onClick={() => go({ screen: "about" })}><Info />About</button>
      </nav>
      <div className="drawer-bottom">
        <button className="drawer-theme" aria-label={`Switch to ${theme ? "light" : "dark"} theme`} onClick={() => update({ theme: theme ? "light" : "dark" })}>{theme ? <Sun /> : <Moon />}</button>
        {user ? <button onClick={() => { close(); logout(); }}><LogOut />Sign out</button> : <button onClick={() => { close(); login(); }}><LogIn />Sign in</button>}
      </div>
    </aside>
  </div>;
}
