"use client";
import { useEffect, useState } from "react";
import { parseSharedDraft, sharedDraftStorageKey } from "@/lib/share-target";

export function Install({ onCompose, hasDraft, username }: { onCompose: () => void; hasDraft: boolean; username: string }) {
  const [ios, setIos] = useState(false);
  const [update, setUpdate] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    const ua = navigator.userAgent;
    const safari = /Safari/i.test(ua) && !/(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA)/i.test(ua);
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    const dismissed = localStorage.getItem("hacx-ios-install-dismissed");
    let visits = Number(localStorage.getItem("hacx-visit-count") || 0);
    if (!sessionStorage.getItem("hacx-visit-counted")) {
      visits += 1;
      localStorage.setItem("hacx-visit-count", String(visits));
      sessionStorage.setItem("hacx-visit-counted", "1");
    }
    setIos(/iphone|ipad|ipod/i.test(ua) && safari && !standalone && !dismissed && visits >= 2);
    const registration = navigator.serviceWorker?.getRegistration();
    void registration?.then(reg => {
      if (!reg) return;
      if (reg.waiting) setUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdate(reg.waiting); });
      });
    });
    const shared = parseSharedDraft(location.search);
    if (shared) {
      localStorage.setItem(sharedDraftStorageKey(username), JSON.stringify(shared));
      history.replaceState(history.state, "", location.pathname);
      onCompose();
    }
    return;
  }, [onCompose, username]);
  const applyUpdate = () => { if (hasDraft || !update) return; update.postMessage({ type: "hacx-activate-update" }); update.addEventListener("statechange", () => { if (update.state === "activated") location.reload(); }); };
  return <aside className="pwa-prompts" aria-live="polite">
    {ios && <div><span>Add Hacx to Home Screen from Share</span><button aria-label="Dismiss install hint" onClick={() => { localStorage.setItem("hacx-ios-install-dismissed", "1"); setIos(false); }}>×</button></div>}
    {update && <button onClick={applyUpdate} disabled={hasDraft}>Update ready</button>}
  </aside>;
}
