"use client";
import { useEffect, useState } from "react";

export function parseSharedDraft(search: string) {
  const params = new URLSearchParams(search);
  if (!params.has("share")) return null;
  const title = params.get("title") || "";
  const text = params.get("text") || "";
  const url = params.get("url") || "";
  return { title, text: [text, url].filter(Boolean).join("\n") || title, url };
}

export function Install({ onCompose, hasDraft }: { onCompose: () => void; hasDraft: boolean }) {
  const [prompt, setPrompt] = useState<Event & { prompt: () => Promise<void> } | null>(null);
  const [ios, setIos] = useState(false);
  const [update, setUpdate] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    const before = (event: Event) => { event.preventDefault(); setPrompt(event as Event & { prompt: () => Promise<void> }); };
    addEventListener("beforeinstallprompt", before);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !("standalone" in navigator && (navigator as Navigator & { standalone?: boolean }).standalone));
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
      localStorage.setItem("hacx-draft-guest-post", JSON.stringify(shared));
      history.replaceState(history.state, "", location.pathname);
      onCompose();
    }
    return () => removeEventListener("beforeinstallprompt", before);
  }, [onCompose]);
  const applyUpdate = () => { if (hasDraft || !update) return; update.postMessage({ type: "hacx-activate-update" }); update.addEventListener("statechange", () => { if (update.state === "activated") location.reload(); }); };
  return <aside className="pwa-prompts" aria-live="polite">
    {prompt && <button onClick={async () => { await prompt.prompt(); setPrompt(null); }}>Install Hacx</button>}
    {ios && <details><summary>Add to Home Screen</summary><p>Tap Share, then “Add to Home Screen”.</p></details>}
    {update && <button onClick={applyUpdate} disabled={hasDraft}>Update ready</button>}
  </aside>;
}
