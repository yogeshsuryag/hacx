"use client";

import { lazy, Suspense, useEffect, useState } from "react";

export const START_SEEN_KEY = "hacx-start-seen";

const TextHoverEffect = lazy(() =>
  import("@/components/ui/text-hover-effect").then(module => ({ default: module.TextHoverEffect })),
);

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return reduced;
}

function StartWordmark() {
  const reduced = usePrefersReducedMotion();
  if (reduced) return <span className="start-wordmark-fallback">HacX</span>;
  return (
    <Suspense fallback={<span className="start-wordmark-fallback">HacX</span>}>
      <TextHoverEffect text="HacX" />
    </Suspense>
  );
}

export function StartScreen({ installable, onInstall, onSignIn, onContinue }: { installable: boolean; onInstall: () => void; onSignIn: () => void; onContinue: () => void }) {
  return (
    <div className="start-screen" role="dialog" aria-modal="true" aria-label="Welcome to Hacx">
      <div className="start-body">
        <div className="start-hero">
          <h1 className="start-wordmark">
            <StartWordmark />
          </h1>
          <p className="start-brand">A Better Tech Twitter</p>
        </div>
        <div className="start-actions">
          {installable
            ? <button type="button" className="start-primary" onClick={onInstall}>Get the app</button>
            : <button type="button" className="start-primary" onClick={onContinue}>Explore HacX</button>}
          <p className="start-have">Already have an account?</p>
          <button type="button" className="start-secondary" onClick={onSignIn}>Sign in</button>
          {installable && <button type="button" className="start-guest" onClick={onContinue}>Continue without account</button>}
        </div>
      </div>
      <footer className="start-footer">
        <a href="/about">About</a>
        <button type="button" onClick={onInstall}>Get App</button>
        <a href="/faq">FAQ</a>
        <a href="/guidelines">Community guidelines</a>
        <a href="https://www.ycombinator.com/legal/#tou" target="_blank" rel="noreferrer">Terms</a>
        <a href="/privacy">Privacy</a>
        <a href="https://github.com/HackerNews/API" target="_blank" rel="noreferrer">API</a>
        <span>© {new Date().getFullYear()} HacX</span>
      </footer>
    </div>
  );
}
