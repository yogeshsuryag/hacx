"use client";
import { APP_VERSION_LABEL } from "@/lib/site";

export const START_SEEN_KEY = "hacx-start-seen";

export function StartScreen({ installable, onInstall, onSignIn, onContinue }: { installable: boolean; onInstall: () => void; onSignIn: () => void; onContinue: () => void }) {
  return (
    <div className="start-screen" role="dialog" aria-modal="true" aria-label="Welcome to Hacx">
      <div className="start-hero">
        <p className="start-wordmark" role="heading" aria-level={2}>hacx</p>
        <p className="start-brand">A Better Tech Twitter</p>
        <p className="start-version">{APP_VERSION_LABEL}</p>
      </div>
      <div className="start-dock">
        <div className="start-actions">
          {installable
            ? <button type="button" className="start-primary" data-start-action="install" onClick={onInstall}>Get the app</button>
            : <button type="button" className="start-primary" data-start-action="continue" onClick={onContinue}>Explore hacx</button>}
          <button type="button" className="start-secondary" data-start-action="signin" onClick={onSignIn}>Sign in</button>
          {installable && <button type="button" className="start-guest" data-start-action="continue" onClick={onContinue}>Continue without account</button>}
        </div>
        <footer className="start-footer">
          <a href="/about">About</a>
          <button type="button" data-start-action="install" onClick={onInstall}>Get the app</button>
          <a href="/faq">FAQ</a>
          <a href="/guidelines">Community guidelines</a>
          <a href="https://www.ycombinator.com/legal/#tou" target="_blank" rel="noreferrer">Terms</a>
          <a href="/privacy">Privacy</a>
          <a href="https://github.com/HackerNews/API" target="_blank" rel="noreferrer">API</a>
          <span>© {new Date().getFullYear()} hacx</span>
        </footer>
      </div>
    </div>
  );
}
