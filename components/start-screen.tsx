"use client";

/** X-style logged-out start screen. The mark is the outlined X with its top-right arm turned into a 90° arrowhead. */
export const START_SEEN_KEY = "hacx-start-seen";

export function StartMark() {
  return (
    <svg className="start-mark" viewBox="0 0 300 300" aria-hidden="true">
      <defs>
        <linearGradient id="start-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a3a3a" />
          <stop offset=".45" stopColor="#5a5a5a" />
          <stop offset=".55" stopColor="#e8e8e8" />
          <stop offset=".65" stopColor="#5a5a5a" />
          <stop offset="1" stopColor="#2e2e2e" />
        </linearGradient>
      </defs>
      <g fill="#000" stroke="url(#start-sheen)" strokeWidth="2.5" strokeLinejoin="miter">
        <path d="M38 282h26L264 48l-22-22z" />
        <path d="M188 14h86v86h-22V36h-64z" />
        <path d="M30 16h72l170 266h-72z" />
        <path d="M60 30h32l150 238h-32z" fill="none" />
      </g>
    </svg>
  );
}

export function StartScreen({ installable, onInstall, onSignIn, onContinue }: { installable: boolean; onInstall: () => void; onSignIn: () => void; onContinue: () => void }) {
  return (
    <div className="start-screen" role="dialog" aria-modal="true" aria-label="Welcome to Hacx">
      <div className="start-body">
        <StartMark />
        <h1>See what’s happening</h1>
        {installable
          ? <button type="button" className="start-primary" onClick={onInstall}>Get the app</button>
          : <button type="button" className="start-primary" onClick={onContinue}>Explore Hacx</button>}
        <p className="start-have">Already have an account?</p>
        <button type="button" className="start-secondary" onClick={onSignIn}>Sign in</button>
        {installable && <button type="button" className="start-guest" onClick={onContinue}>Continue without account</button>}
      </div>
      <footer className="start-footer">
        <a href="https://news.ycombinator.com/newsguidelines.html" target="_blank" rel="noreferrer">About</a>
        <button type="button" onClick={onInstall}>Get App</button>
        <a href="https://news.ycombinator.com/newsfaq.html" target="_blank" rel="noreferrer">Help</a>
        <a href="https://www.ycombinator.com/legal/#tou" target="_blank" rel="noreferrer">Terms</a>
        <a href="https://www.ycombinator.com/legal/#privacy" target="_blank" rel="noreferrer">Privacy</a>
        <a href="https://github.com/HackerNews/API" target="_blank" rel="noreferrer">API</a>
        <span>© {new Date().getFullYear()} Hacx</span>
      </footer>
    </div>
  );
}
