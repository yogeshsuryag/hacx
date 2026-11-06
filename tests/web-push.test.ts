import assert from "node:assert/strict";
import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { parseDeviceSubscription, sendWebPush, type DeviceSubscription } from "../lib/web-push.ts";

const require = createRequire(import.meta.url);
const ece = require("http_ece") as {
  decrypt: (body: Buffer, options: Record<string, unknown>) => Buffer;
};
const VAPID_PUBLIC_KEY_PREFIX = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");

type ClientSubscription = { subscription: DeviceSubscription; clientKey: ReturnType<typeof createECDH>; auth: Buffer };

function clientSubscription(endpoint = "https://updates.push.services.mozilla.com/wpush/v2/test"): ClientSubscription {
  const clientKey = createECDH("prime256v1");
  clientKey.generateKeys();
  const auth = randomBytes(16);
  return {
    subscription: {
      endpoint,
      keys: {
        p256dh: clientKey.getPublicKey().toString("base64url"),
        auth: auth.toString("base64url"),
      },
    },
    clientKey,
    auth,
  };
}

function paddedBase64Url(value: Buffer): string {
  const unpadded = value.toString("base64url");
  return unpadded + "=".repeat((4 - unpadded.length % 4) % 4);
}

function fakeResponse(status: number, headers?: HeadersInit): typeof fetch {
  return async () => new Response(null, { status, headers });
}

test("subscription parser accepts provider URLs and canonicalizes optional key padding", () => {
  const { subscription } = clientSubscription("https://web.push.apple.com:443/push/token?key=value");
  const point = Buffer.from(subscription.keys.p256dh, "base64url");
  const auth = Buffer.from(subscription.keys.auth, "base64url");
  const parsed = parseDeviceSubscription({
    endpoint: subscription.endpoint,
    keys: { p256dh: paddedBase64Url(point), auth: paddedBase64Url(auth) },
  });
  assert.deepEqual(parsed, { ...subscription, endpoint: new URL(subscription.endpoint).href });

  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/token",
    "https://updates.push.services.mozilla.com/wpush/token",
    "https://web.push.apple.com/token",
    "https://a.push.apple.com/token",
    "https://deep.notify.windows.com/push/token",
  ]) {
    assert.equal(parseDeviceSubscription({ ...subscription, endpoint }).endpoint, endpoint);
  }
});

test("subscription parser rejects malicious endpoints and never echoes credentials", () => {
  const { subscription } = clientSubscription();
  const endpoints = [
    "http://fcm.googleapis.com/push/token",
    "https://fcm.googleapis.com.evil.test/push/token",
    "https://fcm.googleapis.com./push/token",
    "https://push.apple.com/token",
    "https://notify.windows.com/push/token",
    "https://notnotify.windows.com/push/token",
    "https://evil.notify.windows.com.evil.test/push/token",
    "https://localhost/push/token",
    "https://127.0.0.1/push/token",
    "https://[::1]/push/token",
    "https://user:credential-secret@fcm.googleapis.com/push/token",
    "https://@fcm.googleapis.com/push/token",
    "https://fcm.googleapis.com:8443/push/token",
    "https://fcm.googleapis.com/push/token#fragment",
    `https://fcm.googleapis.com/${"a".repeat(4100)}`,
  ];
  for (const endpoint of endpoints) {
    assert.throws(() => parseDeviceSubscription({ ...subscription, endpoint }), (error: Error) => {
      assert.equal(error.message, "Invalid Web Push subscription.");
      assert.equal(error.message.includes("credential-secret"), false);
      assert.equal(error.message.includes(endpoint), false);
      return true;
    });
  }
});

test("subscription parser rejects malformed keys, bad points, and noncanonical base64url", () => {
  const { subscription } = clientSubscription();
  const validAuth = subscription.keys.auth;
  const invalidPoint = Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url");
  const cases = [
    { p256dh: "%%%", auth: validAuth },
    { p256dh: Buffer.alloc(33, 4).toString("base64url"), auth: validAuth },
    { p256dh: invalidPoint, auth: validAuth },
    { p256dh: subscription.keys.p256dh + "==", auth: validAuth },
    { p256dh: subscription.keys.p256dh, auth: Buffer.alloc(15).toString("base64url") },
    { p256dh: subscription.keys.p256dh, auth: `${validAuth}=` },
  ];
  for (const keys of cases) {
    assert.throws(() => parseDeviceSubscription({ ...subscription, keys }), /Invalid Web Push subscription/);
  }
});

test("sendWebPush encrypts aes128gcm payloads and signs a provider-audience VAPID JWT", async () => {
  const { subscription, clientKey, auth } = clientSubscription();
  const vapid = generateVAPIDKeys();
  const payload = { message: "Push works 🌐" };
  let captured: { input: RequestInfo | URL; init?: RequestInit } | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    captured = { input, init };
    return new Response(null, { status: 201 });
  };

  assert.deepEqual(await sendWebPush(subscription, payload, {
    subject: "mailto:push-owner@example.test",
    ...vapid,
  }, fetcher), { kind: "accepted" });

  assert.ok(captured);
  assert.equal(captured.input, subscription.endpoint);
  assert.equal(captured.init?.method, "POST");
  assert.equal(captured.init?.redirect, "manual");
  assert.ok(captured.init?.signal);
  const headers = new Headers(captured.init?.headers);
  assert.equal(headers.get("TTL"), "3600");
  assert.equal(headers.get("Urgency"), "normal");
  assert.equal(headers.get("Content-Encoding"), "aes128gcm");
  assert.equal(headers.get("Content-Type"), "application/octet-stream");

  const body = Buffer.from(captured.init?.body as Uint8Array);
  const keyLength = body[20];
  const senderKey = body.subarray(21, 21 + keyLength);
  const decrypted = ece.decrypt(body, {
    version: "aes128gcm",
    salt: body.subarray(0, 16),
    rs: body.readUInt32BE(16),
    dh: senderKey,
    privateKey: clientKey,
    authSecret: auth,
  });
  assert.deepEqual(JSON.parse(decrypted.toString("utf8")), payload);

  const authorization = headers.get("Authorization");
  assert.ok(authorization);
  const tokenMatch = authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(tokenMatch);
  assert.equal(tokenMatch[2], vapid.publicKey);
  const [encodedHeader, encodedPayload, encodedSignature] = tokenMatch[1].split(".");
  const jwtHeader = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
  const jwtPayload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  assert.deepEqual(jwtHeader, { typ: "JWT", alg: "ES256" });
  assert.equal(jwtPayload.aud, "https://updates.push.services.mozilla.com");
  assert.equal(jwtPayload.sub, "mailto:push-owner@example.test");
  assert.ok(Number.isInteger(jwtPayload.exp));

  const publicPoint = Buffer.from(vapid.publicKey, "base64url");
  const publicKey = createPublicKey({
    key: Buffer.concat([VAPID_PUBLIC_KEY_PREFIX, publicPoint]),
    format: "der",
    type: "spki",
  });
  assert.equal(verify(
    "sha256",
    Buffer.from(`${encodedHeader}.${encodedPayload}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(encodedSignature, "base64url"),
  ), true);
});

test("sendWebPush classifies delivery statuses and never follows redirects", async () => {
  const { subscription } = clientSubscription();
  const config = { subject: "mailto:owner@example.test", ...generateVAPIDKeys() };
  const now = 1_700_000_000_000;
  const send = (fetcher: typeof fetch, timestamp = now) => sendWebPush(subscription, { ok: true }, config, fetcher, timestamp);

  assert.deepEqual(await send(fakeResponse(200)), { kind: "accepted" });
  assert.deepEqual(await send(fakeResponse(204)), { kind: "accepted" });
  assert.deepEqual(await send(fakeResponse(404)), { kind: "expired" });
  assert.deepEqual(await send(fakeResponse(410)), { kind: "expired" });
  assert.deepEqual(await send(fakeResponse(400)), { kind: "rejected", status: 400 });

  assert.deepEqual(await send(fakeResponse(429, { "Retry-After": "1" })), {
    kind: "retry", retryAt: now + 60_000,
  });
  assert.deepEqual(await send(fakeResponse(503, { "Retry-After": "999999" })), {
    kind: "retry", retryAt: now + 60 * 60_000,
  });
  assert.deepEqual(await send(fakeResponse(503, { "Retry-After": new Date(now + 90_000).toUTCString() })), {
    kind: "retry", retryAt: now + 90_000,
  });
  assert.deepEqual(await send(fakeResponse(503)), { kind: "retry", retryAt: now + 120_000 });
  assert.deepEqual(await send(async () => { throw new Error("network secret"); }), {
    kind: "retry", retryAt: now + 120_000,
  });

  let redirectMode: RequestRedirect | undefined;
  const redirectFetch: typeof fetch = async (_input, init) => {
    redirectMode = init?.redirect;
    return new Response(null, { status: 302, headers: { Location: "https://elsewhere.invalid/" } });
  };
  assert.deepEqual(await send(redirectFetch), { kind: "rejected", status: 302 });
  assert.equal(redirectMode, "manual");
});

test("provider response bodies are released without changing an accepted result", async () => {
  const { subscription } = clientSubscription();
  const config = { subject: "https://hacx.fastgnome256.chatgpt.site", ...generateVAPIDKeys() };
  let cancelled = false;
  const result = await sendWebPush(subscription, {}, config, async () => new Response(
    new ReadableStream({ cancel() { cancelled = true; } }), { status: 201 },
  ));
  assert.deepEqual(result, { kind: "accepted" });
  assert.equal(cancelled, true);
  assert.deepEqual(await sendWebPush(subscription, {}, config, async () => new Response(
    new ReadableStream({ cancel() { throw new Error("Cleanup failed"); } }), { status: 201 },
  )), { kind: "accepted" });
});

test("invalid subscriptions, oversized payloads, and bad VAPID config never reach fetch or leak credentials", async () => {
  const { subscription } = clientSubscription();
  const config = { subject: "mailto:owner@example.test", ...generateVAPIDKeys() };
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return new Response(null, { status: 201 });
  };

  await assert.rejects(sendWebPush({ ...subscription, endpoint: "https://127.0.0.1/push" }, {}, config, fetcher));
  await assert.rejects(sendWebPush(subscription, { value: "🌐".repeat(1024) }, config, fetcher));
  await assert.rejects(
    sendWebPush(subscription, {}, {
      subject: "mailto:subject-secret@example.test",
      publicKey: "public-key-secret",
      privateKey: "private-key-secret",
    }, fetcher),
    (error: Error) => {
      assert.equal(error.message, "Unable to prepare Web Push notification.");
      assert.equal(error.message.includes("private-key-secret"), false);
      assert.equal(error.message.includes("public-key-secret"), false);
      assert.equal(error.message.includes("subject-secret"), false);
      return true;
    },
  );
  assert.equal(calls, 0);
});
