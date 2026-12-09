// One-time hint that points at the existing customize sheet for Ask / Show / Jobs.
export const TABS_HINT_KEY = "hacx_hint_tabs";
const SESSIONS_KEY = "hacx_sessions";
const SESSION_MARK = "hacx_session_counted";
const FORCE_KEY = "hacx_hint_tabs_force";
const DISCOVERY_TABS = ["ask", "show", "job"];

/** Counts this browser session once (sessionStorage marks it), returns the total. */
export function countSession(local: Storage, session: Storage): number {
  const total = Number(local.getItem(SESSIONS_KEY) || 0) || 0;
  if (session.getItem(SESSION_MARK)) return total;
  session.setItem(SESSION_MARK, "1");
  local.setItem(SESSIONS_KEY, String(total + 1));
  return total + 1;
}

export function tabsHintEligible(opts: { sessions: number; done: boolean; tabs: readonly string[]; webdriver: boolean; forced: boolean }): boolean {
  if (opts.done) return false;
  if (opts.tabs.some((tab) => DISCOVERY_TABS.includes(tab))) return false;
  if (opts.forced) return true;
  return !opts.webdriver && opts.sessions >= 2;
}

export function readTabsHint(tabs: readonly string[]): boolean {
  try {
    // Having added Ask / Show / Jobs retires the hint for good.
    if (tabs.some((tab) => DISCOVERY_TABS.includes(tab))) dismissTabsHint();
    return tabsHintEligible({
      sessions: countSession(localStorage, sessionStorage),
      done: localStorage.getItem(TABS_HINT_KEY) === "1",
      tabs,
      webdriver: !!navigator.webdriver,
      forced: localStorage.getItem(FORCE_KEY) === "1",
    });
  } catch {
    return false;
  }
}

export function dismissTabsHint() {
  try { localStorage.setItem(TABS_HINT_KEY, "1"); } catch {}
}
/** Fired when the hint is retired (dismissed, Add, or the customize sheet opened). */
export const TABS_HINT_DONE = "hacx-tabs-hint-done";
