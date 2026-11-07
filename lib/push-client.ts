type PushStore = typeof import("../public/push-store.js");
type PushState = Awaited<ReturnType<PushStore["readPushState"]>>;
type Subscription = Pick<PushSubscription, "endpoint" | "unsubscribe" | "toJSON">;
type Registration = {
  active: { postMessage(message: unknown, transfer: Transferable[]): void } | null;
  pushManager: { getSubscription(): Promise<Subscription | null>; subscribe(options: PushSubscriptionOptionsInit): Promise<Subscription> };
  getNotifications(): Promise<Pick<Notification, "close" | "data" | "tag">[]>;
};
type ServerState = { configured: boolean; publicKey: string | null; device: string | null; registered: number | null;
  issue: "delivery_rejected" | null; revision: string | null };
export type PushSnapshot = Pick<ServerState, "configured" | "issue"> & {
  enabled: boolean; supported: boolean; permission: NotificationPermission | "unsupported"; localRevision: string;
};
export type PushClientDependencies = {
  store(): Promise<PushStore>;
  request(owner: string, body?: Record<string, unknown>): Promise<unknown>;
  registration(): Promise<Registration | undefined>;
  lock<T>(action: () => Promise<T>): Promise<T>;
  supported(): boolean;
  permission(): NotificationPermission | "unsupported";
  changed(backgroundOwner?: string): void;
};
const changedAccount = () => new Error("Your account or notification settings changed. Try again.");
const validDevice = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
const validTime = (time: unknown): time is number => Number.isSafeInteger(time) && Number(time) > 0;
function serverState(value: unknown): ServerState {
  const data = value as Partial<ServerState> | null;
  if (!data || typeof data.configured !== "boolean" || !(data.publicKey === null || typeof data.publicKey === "string") ||
    !((data.device === null && data.registered === null) || (validDevice(data.device) && validTime(data.registered))) ||
    !(data.issue == null || data.issue === "delivery_rejected") || !(data.revision == null || typeof data.revision === "string"))
    throw new Error("Reply alert settings could not be verified. Try again.");
  return { configured: data.configured, publicKey: data.publicKey, device: data.device, registered: data.registered,
    issue: data.issue || null, revision: data.revision || null };
}
async function endpointId(subscription: Subscription) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(new URL(subscription.endpoint).href));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}
function applicationKey(value: string | null) {
  try {
    const bytes = Uint8Array.from(atob((value || "").replace(/-/g, "+").replace(/_/g, "/")), character => character.charCodeAt(0));
    if (bytes.length !== 65 || bytes[0] !== 4) throw new Error();
    return bytes;
  } catch { throw new Error("Push notifications are temporarily unavailable. Try again later."); }
}
async function verifyWorker(registration: Registration | undefined) {
  if (!registration?.active) throw new Error("Reload Hacx to enable push notifications.");
  await new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = (ok: boolean) => {
      clearTimeout(timer); channel.port1.close();
      if (ok) resolve(); else reject(new Error("Reload Hacx to update notification support."));
    };
    const timer = setTimeout(() => finish(false), 2000);
    channel.port1.onmessage = event => finish(event.data?.version === 2);
    try { registration.active!.postMessage({ type: "hacx-push-capabilities" }, [channel.port2]); }
    catch { channel.port2.close(); finish(false); }
  });
  return registration;
}

export function createPushClient(deps: PushClientDependencies) {
  let foregroundEpoch = 0;
  const readServer = async (owner: string) => serverState(await deps.request(owner));
  const own = (state: PushState, owner: string, revision: string) =>
    state?.owner === owner && state.revision === revision;
  async function closeNotifications(owner: string) {
    try {
      const registration = await deps.registration();
      for (const notification of await registration?.getNotifications() || [])
        if (notification.data?.owner === owner || notification.tag === `hacx-replies-${owner}`) notification.close();
    } catch { /* Closing already displayed alerts is best effort. */ }
  }
  async function captureRevision() {
    try { return (await (await deps.store()).readPushState())?.revision || null; }
    catch { return undefined; }
  }
  async function reconcileIdentity(owner: string | null, revision: string | null | undefined) {
    if (revision === undefined) return;
    try {
      const store = await deps.store(), previous = await store.readPushState();
      const result = await store.setPushIdentity(owner, revision);
      const switched = Boolean(result && previous?.owner && previous.owner !== owner);
      if (switched) await closeNotifications(previous!.owner!);
      if (result) deps.changed(switched ? previous!.owner! : undefined);
    } catch { /* Account access remains usable when optional device storage is denied. */ }
  }
  async function inspect(owner: string): Promise<PushSnapshot> {
    const store = await deps.store(), before = await store.readPushState();
    const server = await readServer(owner);
    await store.setPushIdentity(owner, before?.revision || null);
    let local = await store.readPushState();
    if (local?.owner !== owner) throw changedAccount();
    const supported = deps.supported();
    let native: Subscription | null = null;
    if (supported) {
      const registration = await deps.registration();
      if (server.configured) { applicationKey(server.publicKey); await verifyWorker(registration); }
      native = await registration?.pushManager.getSubscription() || null;
    }
    const enabled = Boolean(local.enabled && local.device === server.device && local.registered === server.registered &&
      native && await endpointId(native) === local.device);
    if (local.enabled && !enabled && local.revision === before?.revision) {
      await store.disablePushState(owner, local.revision);
      local = await store.readPushState();
      deps.changed();
    }
    if (!local || local.owner !== owner) throw changedAccount();
    return { configured: server.configured, issue: server.issue, enabled, supported, permission: deps.permission(), localRevision: local.revision };
  }
  async function enable(owner: string, permission: Promise<NotificationPermission>, expectedRevision: string) {
    // The caller starts this permission promise synchronously in the explicit click handler.
    if (await permission !== "granted") throw new Error("Allow Hacx notifications in your browser settings, then try again.");
    if (!deps.supported()) throw new Error("Push notifications aren’t supported in this browser.");
    await deps.lock(async () => {
      const store = await deps.store(), initial = await store.readPushState();
      if (initial?.owner !== owner || initial.revision !== expectedRevision) throw changedAccount();
      if (initial.enabled) {
        if ((await inspect(owner)).enabled) return;
        throw changedAccount();
      }
      const server = await readServer(owner);
      if (!server.configured) throw new Error("Reply delivery is temporarily unavailable. Try again shortly.");
      const key = applicationKey(server.publicKey);
      const registration = await verifyWorker(await deps.registration());
      const current = () => store.readPushState().then(state => { if (!own(state, owner, initial.revision)) throw changedAccount(); });
      await current();
      const retired = await registration.pushManager.getSubscription();
      if (retired) {
        await retired.unsubscribe();
        if (await registration.pushManager.getSubscription()) throw new Error("Could not reset push notifications. Reload Hacx and try again.");
      }
      await current();
      let subscription: Subscription | undefined;
      try {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await current();
        const result = await deps.request(owner, { action: "enable", subscription: subscription.toJSON(), revision: server.revision }) as
          { ok?: boolean; device?: unknown; registered?: unknown };
        if (!result?.ok || !validDevice(result.device) || !validTime(result.registered) || await endpointId(subscription) !== result.device)
          throw new Error("Device registration could not be verified. Try again.");
        const saved = await store.enablePushState(owner, initial.revision, result.device, result.registered);
        if (!saved) throw changedAccount();
        deps.changed(owner);
      } catch (error) {
        // A lost registration response is never treated as opt-in. An expired endpoint is cleaned up by delivery or session expiry.
        await subscription?.unsubscribe().catch(() => false);
        throw error;
      }
    });
  }
  async function suspend(owner: string) {
    foregroundEpoch++;
    deps.changed(owner);
    const store = await deps.store(), off = await store.disablePushState(owner);
    deps.changed(off ? owner : undefined); await closeNotifications(owner);
    return off?.revision;
  }
  async function cleanup(owner: string, revision: string | undefined, revoke: boolean) {
    if (!revision) return;
    await deps.lock(async () => {
      const store = await deps.store();
      const current = async () => { const state = await store.readPushState(); return own(state, owner, revision) && !state!.enabled; };
      if (!await current()) return;
      const registration = await deps.registration();
      let serverError: unknown;
      if (revoke) {
        try {
          const server = await readServer(owner);
          if (!await current()) return;
          // Even an empty registration needs an opt-out stamp to fence a late, timed-out first enable.
          await deps.request(owner, { action: "disable", device: server.device, registered: server.registered, revision: server.revision });
        } catch (error) { serverError = error; }
      }
      if (!await current()) return;
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription && !await subscription.unsubscribe()) {
        if (await registration!.pushManager.getSubscription()) throw new Error("Notifications are blocked locally. Reconnect and try turning them off again.");
      }
      // Native unsubscribe and the disabled local guard complete device opt-out even when server cleanup is unavailable.
      if (serverError && !registration) throw serverError;
      await closeNotifications(owner);
    });
  }
  async function foreground<T extends { id: number }>(owner: string, candidates: T[], display: (items: T[]) => Promise<boolean>) {
    const epoch = foregroundEpoch;
    const unique = [...new Map(candidates.filter(item => Number.isSafeInteger(item.id) && item.id > 0).map(item => [item.id, item])).values()];
    const run = async (): Promise<"shown" | "none" | "background" | "stale"> => {
      if (!unique.length) return "none";
      if (epoch !== foregroundEpoch) return "stale";
      let store: PushStore, local: PushState;
      try { store = await deps.store(); local = await store.readPushState(); }
      catch { return epoch === foregroundEpoch && await display(unique) ? "shown" : "stale"; }
      if (epoch !== foregroundEpoch || local?.owner !== owner) return "stale";
      if (local.enabled) return "background";
      const key = (id: number) => `reply:${owner}:${id}`;
      const unseen = new Set(await store.unseenPushKeys(unique.map(item => key(item.id)), Date.now()));
      const fresh = unique.filter(item => unseen.has(key(item.id)));
      if (!fresh.length) return "none";
      const current = await store.readPushState();
      if (epoch !== foregroundEpoch || current?.owner !== owner) return "stale";
      if (current.enabled) return "background";
      if (!await display(fresh)) return "stale";
      await store.markPushesSeen(fresh.map(item => key(item.id)), Date.now()).catch(() => {});
      return "shown";
    };
    return deps.supported() ? deps.lock(run) : run();
  }
  return { inspect, enable, captureRevision, reconcileIdentity, suspend,
    foreground, invalidateForeground: () => { foregroundEpoch++; },
    disable: async (owner: string) => cleanup(owner, await suspend(owner), true),
    cleanupSuspended: (owner: string, revision: string | undefined) => cleanup(owner, revision, false),
    active: async (owner: string) => {
      try { const state = await (await deps.store()).readPushState(); return Boolean(state?.enabled && state.owner === owner); }
      catch { return false; }
    },
  };
}

let channel: BroadcastChannel | undefined;
function bridge() {
  if (!channel && typeof BroadcastChannel !== "undefined" && typeof window !== "undefined") {
    channel = new BroadcastChannel("hacx-push");
    channel.onmessage = event => {
      if (event.data?.foregroundOff) browserClient.invalidateForeground();
      window.dispatchEvent(new CustomEvent("hacx-push-change", { detail: event.data }));
    };
  }
}
export function notificationPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}
export function supportsDevicePush() {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && "locks" in navigator &&
    typeof PushManager !== "undefined" && notificationPermission() !== "unsupported";
}
const browserClient = createPushClient({
  async store() {
    bridge();
    const url = new URL("/push-store.js?v=2", location.origin).href;
    const store: PushStore = await import(/* @vite-ignore */ url);
    if (store.PUSH_STORE_VERSION !== 2) throw new Error("Reload Hacx to update notification support.");
    return store;
  },
  async request(owner, body) {
    const response = await fetch(`/api/account/push${body ? "" : `?owner=${encodeURIComponent(owner)}`}`, {
      method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, owner }) } : {}),
    });
    let result: unknown;
    try { result = await response.json(); }
    catch { throw new Error("Reply alert settings are unavailable. Reconnect and try again."); }
    const error = (result as { error?: unknown } | null)?.error;
    if (!response.ok) throw new Error(typeof error === "string" ? error : "Could not update reply alerts. Try again.");
    return result;
  },
  registration: () => navigator.serviceWorker?.getRegistration("/"),
  async lock<T>(action: () => Promise<T>): Promise<T> {
    if (!navigator.locks) throw new Error("Use a current browser to enable push notifications.");
    return await navigator.locks.request("hacx-push-device", action);
  },
  supported: supportsDevicePush, permission: notificationPermission,
  changed: owner => {
    if (owner) {
      browserClient.invalidateForeground();
      try { localStorage.setItem(`hacx-reply-alerts-${owner}`, JSON.stringify({ through: Math.floor(Date.now() / 1000), seen: [], background: true })); }
      catch { /* The enabled device guard still prevents duplicate foreground delivery. */ }
    }
    bridge();
    const detail = { foregroundOff: Boolean(owner) };
    window.dispatchEvent(new CustomEvent("hacx-push-change", { detail }));
    try { channel?.postMessage(detail); } catch { /* Local event still updates this window. */ }
  },
});
export const inspectDevicePush = browserClient.inspect;
export const enableDevicePush = browserClient.enable;
export const disableDevicePush = browserClient.disable;
export const capturePushRevision = browserClient.captureRevision;
export const reconcilePushIdentity = browserClient.reconcileIdentity;
export const suspendDevicePush = browserClient.suspend;
export const cleanupSuspendedPush = browserClient.cleanupSuspended;
export const backgroundPushActive = browserClient.active;
export const deliverForegroundReplies = browserClient.foreground;
