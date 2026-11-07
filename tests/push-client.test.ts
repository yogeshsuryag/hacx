import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPushClient, type PushClientDependencies } from "../lib/push-client.ts";

type State = {
  owner: string | null;
  revision: string;
  enabled: boolean;
  device: string | null;
  registered: number | null;
};
type ServerState = {
  configured: boolean;
  publicKey: string | null;
  device: string | null;
  registered: number | null;
  issue: "delivery_rejected" | null;
  revision: string | null;
};
type FakeSubscription = {
  endpoint: string;
  unsubscribe(): Promise<boolean>;
  toJSON(): PushSubscriptionJSON;
  readonly unsubscribeCount: number;
};
type MemoryStore = {
  readPushState(): Promise<State | null>;
  setPushIdentity(owner: string | null, expectedRevision: string | null): Promise<State | null>;
  enablePushState(owner: string, expectedRevision: string, device: string, registered: number): Promise<State | null>;
  disablePushState(owner: string, expectedRevision?: string): Promise<State | null>;
  snapshot(): State | null;
  unseenPushKeys(keys: string[], now: number): Promise<string[]>;
  markPushesSeen(keys: string[], now: number): Promise<void>;
};
type NotificationFake = {
  data: { owner?: string } | null;
  tag: string;
  close(): void;
  readonly closed: boolean;
};
type RequestHook = (owner: string, body: Record<string, unknown> | undefined) => Promise<unknown>;

const OWNER = "alice";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/fixture";
const DEVICE = createHash("sha256").update(new URL(ENDPOINT).href).digest("hex");
const REGISTERED = 1_800_000_000;
const PUBLIC_KEY = Buffer.from([4, ...Array.from({ length: 64 }, (_, index) => index + 1)]).toString("base64url");
const SERVER: ServerState = {
  configured: true,
  publicKey: PUBLIC_KEY,
  device: null,
  registered: null,
  issue: null,
  revision: "server-revision-1",
};

function copyState(state: State | null): State | null {
  return state ? { ...state } : null;
}

function memoryStore(initial: State | null = {
  owner: OWNER,
  revision: "local-revision-1",
  enabled: false,
  device: null,
  registered: null,
}): MemoryStore {
  let state = copyState(initial);
  let sequence = 1;
  const receipts = new Map<string, number>();
  const freshRevision = () => `local-revision-${++sequence}`;
  return {
    async readPushState() {
      return copyState(state);
    },
    async setPushIdentity(owner, expectedRevision) {
      if ((state?.revision ?? null) !== expectedRevision) return null;
      if (state?.owner === owner) return copyState(state);
      state = { owner, revision: freshRevision(), enabled: false, device: null, registered: null };
      return copyState(state);
    },
    async enablePushState(owner, expectedRevision, device, registered) {
      if (state?.owner !== owner || state.revision !== expectedRevision) return null;
      state = { owner, revision: freshRevision(), enabled: true, device, registered };
      return copyState(state);
    },
    async disablePushState(owner, expectedRevision) {
      if (state?.owner !== owner || (expectedRevision !== undefined && state.revision !== expectedRevision)) return null;
      state = { ...state, revision: freshRevision(), enabled: false };
      return copyState(state);
    },
    snapshot: () => copyState(state),
    async unseenPushKeys(keys, now) { return [...new Set(keys)].filter(key => (receipts.get(key) || 0) <= now); },
    async markPushesSeen(keys, now) { for (const key of keys) receipts.set(key, now + 172800000); },
  };
}

function fixture(options: {
  state?: State | null;
  initialEndpoint?: string;
  server?: ServerState;
  notifications?: Array<{ owner?: string; tag?: string }>;
} = {}) {
  const store = memoryStore(options.state === undefined ? undefined : options.state);
  const requests: Array<{ owner: string; body?: Record<string, unknown> }> = [];
  const notifications: NotificationFake[] = (options.notifications ?? []).map(({ owner, tag }, index) => {
    let closed = false;
    return {
      data: owner ? { owner } : null,
      tag: tag ?? `fixture-${index}`,
      close: () => { closed = true; },
      get closed() { return closed; },
    };
  });
  let native: FakeSubscription | null = null;
  let subscribeCalls = 0;
  let applicationServerKey: number[] | undefined;
  let getSubscriptionCalls = 0;
  let handshakeCalls = 0;
  let permissionReads = 0;
  let changedCalls = 0;
  const subscriptions: FakeSubscription[] = [];
  let subscribeHook: ((subscription: FakeSubscription) => Promise<void> | void) | undefined;
  let requestHook: RequestHook | undefined;
  let serverState: ServerState = { ...(options.server ?? SERVER) };
  let lock = Promise.resolve();

  const makeSubscription = (endpoint = ENDPOINT): FakeSubscription => {
    let unsubscribeCount = 0;
    const subscription: FakeSubscription = {
      endpoint,
      async unsubscribe() {
        unsubscribeCount++;
        if (native === subscription) native = null;
        return true;
      },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "fixture", auth: "fixture" } }),
      get unsubscribeCount() { return unsubscribeCount; },
    };
    subscriptions.push(subscription);
    return subscription;
  };
  if (options.initialEndpoint) native = makeSubscription(options.initialEndpoint);

  const registration = {
    active: {
      postMessage(_message: unknown, transfer: Transferable[]) {
        handshakeCalls++;
        const port = transfer[0] as MessagePort | undefined;
        assert.ok(port, "worker capability handshake transfers a MessagePort");
        port.postMessage({ version: 1 });
        port.close();
      },
    },
    pushManager: {
      async getSubscription() {
        getSubscriptionCalls++;
        return native;
      },
      async subscribe(options: PushSubscriptionOptionsInit) {
        subscribeCalls++;
        if (options.applicationServerKey) applicationServerKey = Array.from(options.applicationServerKey as Uint8Array);
        const subscription = makeSubscription();
        native = subscription;
        await subscribeHook?.(subscription);
        return subscription;
      },
    },
    async getNotifications() {
      return notifications;
    },
  };

  const deps: PushClientDependencies = {
    async store() {
      // The adapter deliberately models the store contract and its CAS rules, not IndexedDB.
      return store as unknown as Awaited<ReturnType<PushClientDependencies["store"]>>;
    },
    async request(owner, body) {
      requests.push({ owner, ...(body ? { body } : {}) });
      if (requestHook) return requestHook(owner, body);
      if (!body) return { ...serverState };
      if (body.action === "enable") return { ok: true, device: DEVICE, registered: REGISTERED };
      return { ok: true };
    },
    async registration() {
      // Only this narrow fake boundary stands in for the browser's Registration interface.
      return registration as unknown as NonNullable<Awaited<ReturnType<PushClientDependencies["registration"]>>>;
    },
    lock: action => {
      const result = lock.then(action);
      lock = result.then(() => {}, () => {});
      return result;
    },
    supported: () => true,
    permission: () => { permissionReads++; return "default"; },
    changed: () => { changedCalls++; },
  };
  const client = createPushClient(deps);
  const controlledClient = { ...client, enable: (owner: string, permission: Promise<NotificationPermission>, revision = store.snapshot()?.revision || "") =>
    client.enable(owner, permission, revision) };
  return {
    client: controlledClient,
    store,
    requests,
    notifications,
    subscriptions,
    makeSubscription,
    get native() { return native; },
    setNative(subscription: FakeSubscription | null) { native = subscription; },
    setServerState(state: ServerState) { serverState = { ...state }; },
    setRequestHook(hook: RequestHook) { requestHook = hook; },
    setSubscribeHook(hook: (subscription: FakeSubscription) => Promise<void> | void) { subscribeHook = hook; },
    get subscribeCalls() { return subscribeCalls; },
    get applicationServerKey() { return applicationServerKey; },
    get getSubscriptionCalls() { return getSubscriptionCalls; },
    get handshakeCalls() { return handshakeCalls; },
    get permissionReads() { return permissionReads; },
    get changedCalls() { return changedCalls; },
  };
}

const enabledState = (overrides: Partial<State> = {}): State => ({
  owner: OWNER,
  revision: "local-revision-1",
  enabled: true,
  device: DEVICE,
  registered: REGISTERED,
  ...overrides,
});

test("inspect reports state without prompting or creating a subscription", async () => {
  const f = fixture();
  const snapshot = await f.client.inspect(OWNER);

  assert.equal(snapshot.enabled, false);
  assert.equal(snapshot.supported, true);
  assert.equal(snapshot.permission, "default");
  assert.equal(f.permissionReads, 1, "inspection only reads the injected permission status");
  assert.equal(f.subscribeCalls, 0);
  assert.equal(f.getSubscriptionCalls, 1, "inspection checks for an existing native subscription without creating one");
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].body, undefined);
  assert.equal(f.handshakeCalls, 1, "configured push checks the worker over a real MessageChannel");
});

test("enable verifies endpoint receipt and persists local opt-in only after server success", async () => {
  const f = fixture();
  const statesDuringRegistration: Array<State | null> = [];
  f.setRequestHook(async (_owner, body) => {
    if (!body) return { ...SERVER };
    statesDuringRegistration.push(f.store.snapshot());
    return { ok: true, device: DEVICE, registered: REGISTERED };
  });

  await f.client.enable(OWNER, Promise.resolve("granted"));

  assert.equal(statesDuringRegistration[0]?.enabled, false, "no local opt-in while the server reply is pending");
  assert.equal(f.store.snapshot()?.enabled, true);
  assert.equal(f.store.snapshot()?.device, DEVICE);
  assert.equal(f.store.snapshot()?.registered, REGISTERED);
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.requests[1].body, {
    action: "enable",
    subscription: {
      endpoint: ENDPOINT,
      expirationTime: null,
      keys: { p256dh: "fixture", auth: "fixture" },
    },
    revision: SERVER.revision,
  });
  assert.equal(f.subscribeCalls, 1);
  assert.equal(f.native?.unsubscribeCount, 0);
  assert.deepEqual(f.applicationServerKey, Array.from(Buffer.from(PUBLIC_KEY, "base64url")));
  assert.equal(f.changedCalls, 1);
});

test("denied permission never enters push setup or subscribes", async () => {
  const f = fixture();
  await assert.rejects(f.client.enable(OWNER, Promise.resolve("denied")), /Allow Hacx notifications/);
  assert.equal(f.requests.length, 0);
  assert.equal(f.subscribeCalls, 0);
  assert.equal(f.store.snapshot()?.enabled, false);
});

test("a lost registration response leaves local opt-in off and unsubscribes the operation-owned endpoint", async () => {
  const f = fixture();
  f.setRequestHook(async (_owner, body) => {
    if (!body) return { ...SERVER };
    throw new Error("connection lost after request");
  });

  await assert.rejects(f.client.enable(OWNER, Promise.resolve("granted")), /connection lost/);
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(f.native, null);
  assert.equal(f.subscriptions[0].unsubscribeCount, 1);
});

test("malformed registration receipts and receipts for a different endpoint fail closed", async (t) => {
  const cases: Array<{ name: string; receipt: unknown }> = [
    { name: "invalid registration timestamp", receipt: { ok: true, device: DEVICE, registered: 0 } },
    {
      name: "valid device id for a different endpoint",
      receipt: {
        ok: true,
        device: createHash("sha256").update("https://fcm.googleapis.com/fcm/send/not-this-device").digest("hex"),
        registered: REGISTERED,
      },
    },
  ];
  for (const item of cases) {
    await t.test(item.name, async () => {
      const f = fixture();
      f.setRequestHook(async (_owner, body) => body ? item.receipt : { ...SERVER });
      await assert.rejects(f.client.enable(OWNER, Promise.resolve("granted")), /could not be verified/);
      assert.equal(f.store.snapshot()?.enabled, false);
      assert.equal(f.native, null);
      assert.equal(f.subscriptions[0].unsubscribeCount, 1);
    });
  }
});

test("an account change during native subscribe prevents registration and cleans up that operation's subscription", async () => {
  const f = fixture();
  f.setSubscribeHook(async () => {
    const current = f.store.snapshot()!;
    assert.ok(await f.store.setPushIdentity("bob", current.revision));
  });

  await assert.rejects(f.client.enable(OWNER, Promise.resolve("granted")), /account or notification settings changed/);
  assert.equal(f.store.snapshot()?.owner, "bob");
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(f.requests.filter(({ body }) => body?.action === "enable").length, 0);
  assert.equal(f.native, null);
  assert.equal(f.subscriptions[0].unsubscribeCount, 1);
});

test("a disable revision change while registration is pending cannot resurrect local opt-in", async () => {
  const f = fixture();
  f.setRequestHook(async (_owner, body) => {
    if (!body) return { ...SERVER };
    const current = f.store.snapshot()!;
    assert.ok(await f.store.disablePushState(OWNER, current.revision));
    return { ok: true, device: DEVICE, registered: REGISTERED };
  });

  await assert.rejects(f.client.enable(OWNER, Promise.resolve("granted")), /account or notification settings changed/);
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(f.native, null);
  assert.equal(f.subscriptions[0].unsubscribeCount, 1);
});

test("a permission prompt resolved after logout cannot adopt the newer suspended revision", async () => {
  const f = fixture();
  let grant!: (permission: NotificationPermission) => void;
  const pending = f.client.enable(OWNER, new Promise(resolve => { grant = resolve; }));
  await f.client.suspend(OWNER);
  grant("granted");
  await assert.rejects(pending, /account or notification settings changed/);
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(f.subscribeCalls, 0);
});

test("disable closes only this owner's alerts and guards locally before conditional server revocation", async () => {
  const f = fixture({
    state: enabledState(),
    initialEndpoint: ENDPOINT,
    server: { ...SERVER, device: DEVICE, registered: REGISTERED },
    notifications: [
      { owner: OWNER },
      { tag: `hacx-replies-${OWNER}` },
      { owner: "bob" },
      { tag: "unrelated" },
    ],
  });
  let guardHeldBeforeEveryRequest = true;
  f.setRequestHook(async (_owner, body) => {
    const guarded = !(await f.client.active(OWNER)) && f.notifications[0].closed && f.notifications[1].closed;
    if (!guarded) guardHeldBeforeEveryRequest = false;
    if (!body) return { ...SERVER, device: DEVICE, registered: REGISTERED };
    return { ok: true };
  });

  await f.client.disable(OWNER);

  assert.equal(guardHeldBeforeEveryRequest, true, "local delivery is blocked before either server read or revocation");
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(f.notifications[0].closed, true);
  assert.equal(f.notifications[1].closed, true);
  assert.equal(f.notifications[2].closed, false);
  assert.equal(f.notifications[3].closed, false);
  assert.equal(f.native, null);
  const revoke = f.requests.find(({ body }) => body?.action === "disable");
  assert.deepEqual(revoke?.body, {
    action: "disable",
    device: DEVICE,
    registered: REGISTERED,
    revision: SERVER.revision,
  });
});

test("server cleanup failure still leaves a disabled local guard and removes native delivery", async () => {
  const f = fixture({ state: enabledState(), initialEndpoint: ENDPOINT, server: { ...SERVER, device: DEVICE, registered: REGISTERED } });
  f.setRequestHook(async (_owner, body) => {
    if (!body) return { ...SERVER, device: DEVICE, registered: REGISTERED };
    throw new Error("server unavailable");
  });

  await f.client.disable(OWNER);
  assert.equal(f.store.snapshot()?.enabled, false);
  assert.equal(await f.client.active(OWNER), false);
  assert.equal(f.native, null);
  assert.equal(f.subscriptions[0].unsubscribeCount, 1);
});

test("suspended cleanup with an old owner and revision cannot unsubscribe a newer device", async () => {
  const f = fixture({ state: enabledState(), initialEndpoint: ENDPOINT });
  const oldRevision = await f.client.suspend(OWNER);
  assert.ok(oldRevision);
  assert.ok(await f.store.setPushIdentity("bob", oldRevision!));
  const newer = f.makeSubscription("https://fcm.googleapis.com/fcm/send/newer");
  f.setNative(newer);

  await f.client.cleanupSuspended(OWNER, oldRevision);

  assert.equal(f.native, newer);
  assert.equal(newer.unsubscribeCount, 0);
  assert.equal(f.requests.length, 0);
});

test("stale identity reconciliation cannot overwrite a newer local account record", async () => {
  const f = fixture();
  const captured = await f.client.captureRevision();
  assert.ok(captured);
  assert.ok(await f.store.setPushIdentity("bob", captured!));
  const newer = f.store.snapshot();

  await f.client.reconcileIdentity(OWNER, captured);

  assert.deepEqual(f.store.snapshot(), newer);
  assert.equal(f.store.snapshot()?.owner, "bob");
  assert.equal(f.changedCalls, 0);
});

test("background delivery is active only for the matching enabled owner", async () => {
  const f = fixture({ state: enabledState() });
  assert.equal(await f.client.active(OWNER), true);
  assert.equal(await f.client.active("bob"), false);
  const current = f.store.snapshot()!;
  assert.ok(await f.store.setPushIdentity("bob", current.revision));
  assert.equal(await f.client.active(OWNER), false);
  assert.equal(await f.client.active("bob"), false);
});

test("a repeated enable verifies the current session and native registration instead of trusting local opt-in", async () => {
  const valid = fixture({ state: enabledState(), initialEndpoint: ENDPOINT, server: { ...SERVER, device: DEVICE, registered: REGISTERED } });
  await valid.client.enable(OWNER, Promise.resolve("granted"));
  assert.equal(valid.requests.length, 1);
  assert.equal(valid.subscribeCalls, 0);
  const stale = fixture({ state: enabledState(), initialEndpoint: ENDPOINT });
  await assert.rejects(stale.client.enable(OWNER, Promise.resolve("granted")), /account or notification settings changed/);
  assert.equal(stale.store.snapshot()?.enabled, false);
  assert.equal(stale.subscribeCalls, 0);
});

test("foreground delivery shares per-reply receipts and serializes concurrent app windows", async () => {
  const f = fixture(), shown: number[][] = [];
  await f.store.markPushesSeen([`reply:${OWNER}:100`], Date.now());
  const display = async (items: { id: number }[]) => { shown.push(items.map(item => item.id)); return true; };
  await Promise.all([
    f.client.foreground(OWNER, [{ id: 100 }, { id: 101 }], display),
    f.client.foreground(OWNER, [{ id: 101 }, { id: 102 }], display),
  ]);
  assert.deepEqual(shown, [[101], [102]]);
  assert.equal(await f.client.foreground(OWNER, [{ id: 102 }], display), "none");
});

test("foreground delivery yields to active push and does not mark cancelled display as seen", async () => {
  const active = fixture({ state: enabledState() });
  assert.equal(await active.client.foreground(OWNER, [{ id: 123 }], async () => assert.fail("Push owns delivery")), "background");
  const f = fixture();
  assert.equal(await f.client.foreground(OWNER, [{ id: 123 }], async () => false), "stale");
  assert.deepEqual(await f.store.unseenPushKeys([`reply:${OWNER}:123`], Date.now()), [`reply:${OWNER}:123`]);
});

test("foreground alerts remain usable when optional device storage is denied", async () => {
  const f = fixture();
  f.store.readPushState = async () => { throw new Error("Storage denied"); };
  let shown = 0;
  assert.equal(await f.client.foreground(OWNER, [{ id: 123 }], async () => { shown++; return true; }), "shown");
  assert.equal(shown, 1);
});

test("logout invalidates foreground work waiting for display and closes late display requests", async () => {
  const f = fixture();
  let show!: () => void, entered!: () => void, visible = false;
  const waiting = new Promise<void>(resolve => { entered = resolve; });
  const display = f.client.foreground(OWNER, [{ id: 123 }], async () => {
    entered(); await new Promise<void>(resolve => { show = resolve; }); visible = true; return true;
  });
  await waiting;
  f.notifications.push({ data: { owner: OWNER }, tag: "late", close: () => { visible = false; }, get closed() { return !visible; } });
  const revision = await f.client.suspend(OWNER);
  const cleanup = f.client.cleanupSuspended(OWNER, revision);
  show(); await display; await cleanup;
  assert.equal(visible, false);
});

test("inspect invalidates a server/native mismatch only if its local revision is unchanged", async (t) => {
  await t.test("unchanged revision is disabled", async () => {
    const f = fixture({ state: enabledState(), initialEndpoint: ENDPOINT });
    f.setServerState({ ...SERVER, device: "f".repeat(64), registered: REGISTERED });

    const snapshot = await f.client.inspect(OWNER);

    assert.equal(snapshot.enabled, false);
    assert.equal(f.store.snapshot()?.enabled, false);
    assert.equal(f.changedCalls, 1);
  });

  await t.test("newer enabled record is preserved", async () => {
    const f = fixture({ state: enabledState(), initialEndpoint: ENDPOINT });
    const newerDevice = createHash("sha256").update("https://fcm.googleapis.com/fcm/send/newer").digest("hex");
    const newerSubscription = f.makeSubscription("https://fcm.googleapis.com/fcm/send/newer");
    f.setRequestHook(async () => {
      const before = f.store.snapshot()!;
      const off = await f.store.disablePushState(OWNER, before.revision);
      assert.ok(off);
      assert.ok(await f.store.enablePushState(OWNER, off!.revision, newerDevice, REGISTERED + 1));
      f.setNative(newerSubscription);
      return { ...SERVER, device: DEVICE, registered: REGISTERED };
    });

    const snapshot = await f.client.inspect(OWNER);

    assert.equal(snapshot.enabled, false, "the server's older state does not verify the current device");
    assert.equal(f.store.snapshot()?.enabled, true);
    assert.equal(f.store.snapshot()?.device, newerDevice);
    assert.equal(f.store.snapshot()?.registered, REGISTERED + 1);
    assert.equal(f.changedCalls, 0, "stale inspection does not publish a local state change");
  });
});
