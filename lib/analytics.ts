import { PING_EVENTS, type PingEvent } from "./ping.ts";

const UID_KEY = "hacx_uid";
const DAY_KEY = "hacx_ping_day";
const QUEUE_KEY = "hacx_ping_q";

let booted = false;
let queueLoaded = false;
let timer = 0;
let queue: Partial<Record<PingEvent, number>> = {};

export function analyticsDisabled() {
  if (import.meta.env?.DEV === true) return true;
  if (typeof navigator !== "undefined" && navigator.webdriver) return true;
  if (typeof location !== "undefined") {
    const host = location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return true;
  }
  return false;
}

function loadQueue() {
  if (queueLoaded) return;
  queueLoaded = true;
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    if (!stored || typeof stored !== "object") return;
    for (const name of PING_EVENTS) {
      const n = stored[name];
      if (Number.isInteger(n) && n > 0) queue[name] = (queue[name] || 0) + n;
    }
  } catch {}
}

function saveQueue() {
  try {
    if (!Object.keys(queue).length) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {}
}

function uid() {
  try {
    let id = localStorage.getItem(UID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(UID_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

function standalone() {
  try {
    return (
      matchMedia("(display-mode: standalone)").matches ||
      matchMedia("(display-mode: fullscreen)").matches ||
      matchMedia("(display-mode: minimal-ui)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone
    );
  } catch {
    return false;
  }
}

function schedule(ms: number) {
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    flush();
  }, ms);
}

export function flush() {
  if (typeof window === "undefined" || analyticsDisabled()) return;
  loadQueue();
  const id = uid();
  if (!id) return;
  const day = new Date().toISOString().slice(0, 10);
  let sent = "";
  try {
    sent = localStorage.getItem(DAY_KEY) || "";
  } catch {}
  const events = { ...queue };
  if (sent === day && !Object.keys(events).length) return;
  const body = JSON.stringify({
    uid: id,
    standalone: standalone(),
    ...(Object.keys(events).length ? { events } : {}),
  });
  const payload = new Blob([body], { type: "application/json" });
  const ok = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/ping", payload);
  if (!ok) {
    void fetch("/api/ping", {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
      keepalive: true,
      mode: "same-origin",
    }).catch(() => {});
  }
  queue = {};
  saveQueue();
  try {
    localStorage.setItem(DAY_KEY, day);
  } catch {}
}

export function track(name: PingEvent) {
  if (typeof window === "undefined" || analyticsDisabled()) return;
  loadQueue();
  queue[name] = (queue[name] || 0) + 1;
  saveQueue();
  schedule(2000);
}

export function bootAnalytics() {
  if (typeof window === "undefined" || analyticsDisabled() || booted) return;
  booted = true;
  loadQueue();
  const kick = () => flush();
  if (typeof requestIdleCallback === "function") requestIdleCallback(kick, { timeout: 4000 });
  else setTimeout(kick, 1500);
  addEventListener("pagehide", kick, { capture: true });
  addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}
