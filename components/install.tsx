"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { parseSharedDraft, sharedDraftStorageKey } from "@/lib/share-target";

const DISMISS_KEY = "hacx-install-dismissed-at";
const INSTALLED_KEY = "hacx-install-state";
const VISIT_KEY = "hacx-visit-count";
const VISIT_COUNTED_KEY = "hacx-visit-counted";
const IOS_DISMISS_KEY = "hacx-ios-install-dismissed";
const FOURTEEN_DAYS = 14 * 24 * 60 * 60 * 1000;

type PromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// Capture at import time, before React mounts: Chrome fires
// `beforeinstallprompt` early and a listener added in an effect can miss it.
let deferredPrompt: PromptEvent | null = null;
const promptSubscribers = new Set<() => void>();

function updatePrompt(event: PromptEvent | null) {
  deferredPrompt = event;
  promptSubscribers.forEach((notify) => notify());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    updatePrompt(event as PromptEvent);
  });
  window.addEventListener("appinstalled", () => {
    try {
      localStorage.setItem(INSTALLED_KEY, "installed");
    } catch {}
    updatePrompt(null);
  });
}

export function hasInstallPrompt() {
  return deferredPrompt !== null;
}

function subscribePrompt(notify: () => void) {
  promptSubscribers.add(notify);
  return () => {
    promptSubscribers.delete(notify);
  };
}

function serverHasInstallPrompt() {
  return false;
}

function HacxIcon() {
  return (
    <svg className="install-card-icon" viewBox="0 0 128 128" aria-hidden="true">
      <rect width="128" height="128" rx="28" fill="#ef622d" />
      <path d="M30 30h13v28c5-7 12-10 21-10 14 0 22 9 22 24v27H73V74c0-10-4-15-12-15-10 0-18 7-18 18v22H30z" fill="#fff" />
      <path d="M83 29h22v22M104 30 81 53" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Install({ onCompose, hasDraft, username }: { onCompose: () => void; hasDraft: boolean; username: string }) {
  const promptReady = useSyncExternalStore(subscribePrompt, hasInstallPrompt, serverHasInstallPrompt);
  const [standalone, setStandalone] = useState(true);
  const [visits, setVisits] = useState(0);
  const [timedReady, setTimedReady] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [closing, setClosing] = useState(false);
  const [ios, setIos] = useState(false);
  const [iosDismissed, setIosDismissed] = useState(false);
  const [update, setUpdate] = useState<ServiceWorker | null>(null);
  const exitTimer = useRef(0);

  useEffect(() => {
    const mq = matchMedia("(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)");
    const checkStandalone = () =>
      setStandalone(mq.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    checkStandalone();
    mq.addEventListener("change", checkStandalone);

    const ua = navigator.userAgent;
    const safari = /Safari/i.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA)/i.test(ua);
    setIos(/iphone|ipad|ipod/i.test(ua) && safari);
    setIosDismissed(localStorage.getItem(IOS_DISMISS_KEY) === "1");

    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
    setDismissed(dismissedAt > 0 && Date.now() - dismissedAt < FOURTEEN_DAYS);
    setAccepted(localStorage.getItem(INSTALLED_KEY) === "installed");

    let count = Number(localStorage.getItem(VISIT_KEY) || 0);
    if (!sessionStorage.getItem(VISIT_COUNTED_KEY)) {
      count += 1;
      localStorage.setItem(VISIT_KEY, String(count));
      sessionStorage.setItem(VISIT_COUNTED_KEY, "1");
    }
    setVisits(count);
    const timer = window.setTimeout(() => setTimedReady(true), 20_000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(exitTimer.current);
      mq.removeEventListener("change", checkStandalone);
    };
  }, []);

  useEffect(() => {
    const registration = navigator.serviceWorker?.getRegistration();
    void registration?.then((reg) => {
      if (!reg) return;
      if (reg.waiting) setUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdate(reg.waiting);
        });
      });
    });
    const shared = parseSharedDraft(location.search);
    if (shared) {
      localStorage.setItem(sharedDraftStorageKey(username), JSON.stringify(shared));
      history.replaceState(history.state, "", location.pathname);
      onCompose();
    }
  }, [onCompose, username]);

  const finish = (installed: boolean) => {
    setClosing(true);
    exitTimer.current = window.setTimeout(() => {
      if (installed) setAccepted(true);
      else setDismissed(true);
      updatePrompt(null);
      setClosing(false);
    }, 180);
  };

  const installNow = async () => {
    const event = deferredPrompt;
    if (!event) return;
    try {
      await event.prompt();
      const choice = await event.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      if (choice.outcome === "accepted") {
        try {
          localStorage.setItem(INSTALLED_KEY, "installed");
        } catch {}
        finish(true);
      } else finish(false);
    } catch {
      finish(false);
    }
  };

  const dismissCard = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    finish(false);
  };

  const eligible = promptReady && !standalone && !accepted && !dismissed && (visits >= 2 || timedReady);
  const showIos = ios && !standalone && !iosDismissed;

  return (
    <aside className="pwa-prompts" aria-live="polite">
      {eligible && (
        <section className={`install-card${closing ? " is-exiting" : ""}`} aria-label="Install Hacx">
          <HacxIcon />
          <div className="install-card-copy">
            <strong>Install Hacx</strong>
            <span>Faster, full screen, works offline</span>
          </div>
          <button className="install-card-action" onClick={() => void installNow()}>
            Install
          </button>
          <button className="install-card-close" aria-label="Dismiss install prompt" onClick={dismissCard}>
            ×
          </button>
        </section>
      )}
      {showIos && (
        <section className="install-card ios-hint" aria-label="Install Hacx on iPhone">
          <HacxIcon />
          <div className="install-card-copy">
            <strong>Install Hacx</strong>
            <span>Add to Home Screen from Share</span>
          </div>
          <button
            className="install-card-close"
            aria-label="Dismiss install hint"
            onClick={() => {
              localStorage.setItem(IOS_DISMISS_KEY, "1");
              setIosDismissed(true);
            }}
          >
            ×
          </button>
        </section>
      )}
      {update && (
        <button className="update-button" onClick={applyUpdate} disabled={hasDraft}>
          Update ready
        </button>
      )}
    </aside>
  );

  function applyUpdate() {
    if (hasDraft || !update) return;
    update.postMessage({ type: "hacx-activate-update" });
    update.addEventListener("statechange", () => {
      if (update.state === "activated") location.reload();
    });
  }
}
