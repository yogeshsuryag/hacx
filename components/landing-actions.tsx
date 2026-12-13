"use client";
import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { START_SEEN_KEY, rememberStartSeen } from "@/lib/navigation";
import type { InstallPromptEvent } from "@/lib/pwa-install";

type WindowWithPrompt = Window & { __hacxPrompt?: InstallPromptEvent };

let deferredPrompt: InstallPromptEvent | null = null;
const promptSubscribers = new Set<() => void>();

function updatePrompt(event: InstallPromptEvent | null) {
  deferredPrompt = event;
  promptSubscribers.forEach((notify) => notify());
}

if (typeof window !== "undefined") {
  const win = window as WindowWithPrompt;
  if (win.__hacxPrompt) {
    deferredPrompt = win.__hacxPrompt;
    delete win.__hacxPrompt;
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    updatePrompt(event as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => updatePrompt(null));
}

function subscribePrompt(notify: () => void) {
  promptSubscribers.add(notify);
  return () => {
    promptSubscribers.delete(notify);
  };
}

function getPromptSnapshot() {
  return deferredPrompt;
}

function getServerPromptSnapshot() {
  return null;
}

function markSeen() {
  try {
    localStorage.setItem(START_SEEN_KEY, "true");
  } catch { /* Storage can be unavailable in private browsing. */ }
  rememberStartSeen();
}

function hasStandaloneDisplay() {
  try {
    return (
      matchMedia("(display-mode: standalone)").matches ||
      matchMedia("(display-mode: fullscreen)").matches ||
      matchMedia("(display-mode: minimal-ui)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    );
  } catch {
    return false;
  }
}

export function LandingActions({ year }: { year: number }) {
  const router = useRouter();
  const installPrompt = useSyncExternalStore(
    subscribePrompt,
    getPromptSnapshot,
    getServerPromptSnapshot,
  );

  useEffect(() => {
    const win = window as WindowWithPrompt;
    if (win.__hacxPrompt) {
      const early = win.__hacxPrompt;
      delete win.__hacxPrompt;
      updatePrompt(early);
    }
    document.documentElement.dataset.hydrated = "1";
    // Fallback redirect if localStorage/standalone was present before the cookie existed.
    if (location.pathname !== "/") return;
    let returning = hasStandaloneDisplay();
    try {
      const seen = localStorage.getItem(START_SEEN_KEY);
      const identity = localStorage.getItem("hacx-identity");
      if (seen === "true" || (identity && identity !== "null")) returning = true;
    } catch { /* Ignore storage errors. */ }
    if (returning) {
      rememberStartSeen();
      location.replace(`/feed${location.search}`);
    }
  }, []);

  async function handleInstall() {
    try {
      const { openPwaInstall } = await import("@/lib/pwa-install");
      await openPwaInstall(installPrompt);
      if (installPrompt) updatePrompt(null);
    } catch {
      router.push("/install");
    }
  }

  return (
    <div className="start-dock">
      <div className="start-actions">
        {installPrompt ? (
          <>
            <button
              type="button"
              className="start-primary"
              data-start-action="install"
              onClick={() => void handleInstall()}
            >
              Get the app
            </button>
            <a
              className="start-secondary"
              data-start-action="signin"
              href="/feed?login=1"
              onClick={markSeen}
            >
              Sign in
            </a>
            <a
              className="start-guest"
              data-start-action="continue"
              href="/feed"
              onClick={markSeen}
            >
              Continue without account
            </a>
          </>
        ) : (
          <>
            <a
              className="start-primary"
              data-start-action="continue"
              href="/feed"
              onClick={markSeen}
            >
              Explore hacx
            </a>
            <a
              className="start-secondary"
              data-start-action="signin"
              href="/feed?login=1"
              onClick={markSeen}
            >
              Sign in
            </a>
          </>
        )}
      </div>
      <footer className="start-footer">
        <a href="/about">About</a>
        <a
          href="/install"
          data-start-action="install"
          onClick={(event) => {
            event.preventDefault();
            void handleInstall();
          }}
        >
          Get the app
        </a>
        <a href="/faq">FAQ</a>
        <a href="/guidelines">Community guidelines</a>
        <a href="https://www.ycombinator.com/legal/#tou" target="_blank" rel="noreferrer">Terms</a>
        <a href="/privacy">Privacy</a>
        <a href="https://github.com/HackerNews/API" target="_blank" rel="noreferrer">API</a>
        <span>© {year} hacx</span>
      </footer>
    </div>
  );
}
