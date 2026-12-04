"use client";

/** Hacx-themed logged-out start screen. The brand mark keeps a sharp 90° arrowhead at the top right. */
export const START_SEEN_KEY = "hacx-start-seen";

export function StartMark() {
  return (
    <svg className="start-mark" viewBox="0 0 128 128" overflow="visible" aria-hidden="true">
      <defs>
        <filter id="start-rim-glow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect width="128" height="128" rx="28" fill="var(--orange, #ef622d)" />
      <path d="M30 30h13v28c5-7 12-10 21-10 14 0 22 9 22 24v27H73V74c0-10-4-15-12-15-10 0-18 7-18 18v22H30z" fill="#fff" />
      <path d="M83 29h22v22M104 30 81 53" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="butt" strokeLinejoin="miter" strokeMiterlimit="2" />
      <rect className="start-rim start-rim-glow" x="2" y="2" width="124" height="124" rx="26" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray="11 89" filter="url(#start-rim-glow)" />
      <rect className="start-rim" x="2" y="2" width="124" height="124" rx="26" fill="none" stroke="#fff" strokeWidth="2.25" strokeLinecap="round" pathLength="100" strokeDasharray="11 89" />
    </svg>
  );
}

export function StartScreen({ installable, onInstall, onSignIn, onContinue }: { installable: boolean; onInstall: () => void; onSignIn: () => void; onContinue: () => void }) {
  return (
    <div className="start-screen" role="dialog" aria-modal="true" aria-label="Welcome to Hacx">
      <div className="start-body">
        <div className="start-mark-wrap">
          <StartMark />
        </div>
        <p className="start-name">Hacx</p>
        <h1>The stories hackers are talking about</h1>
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
