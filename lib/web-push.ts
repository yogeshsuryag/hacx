import { createECDH } from "node:crypto";
import { generateRequestDetails } from "web-push";

export type DeviceSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export type VapidConfig = { subject: string; publicKey: string; privateKey: string };

export type PushDelivery =
  | { kind: "accepted" }
  | { kind: "expired" }
  | { kind: "retry"; retryAt: number }
  | { kind: "rejected"; status: number };

const MAX_ENDPOINT_LENGTH = 4096;
const MAX_PAYLOAD_BYTES = 3072;
const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_MS = 2 * 60_000;
const MIN_RETRY_MS = 60_000;
const MAX_RETRY_MS = 60 * 60_000;
const INVALID_SUBSCRIPTION = "Invalid Web Push subscription.";
const PREPARATION_ERROR = "Unable to prepare Web Push notification.";

function decodeCanonicalBase64Url(value: unknown, expectedLength: number): Buffer | null {
  const maxEncodedLength = Math.ceil(expectedLength / 3) * 4;
  if (typeof value !== "string" || value.length > maxEncodedLength ||
    !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;

  const padding = value.match(/=*$/)?.[0] ?? "";
  const unpadded = padding ? value.slice(0, -padding.length) : value;
  const remainder = unpadded.length % 4;
  if (remainder === 1) return null;
  const requiredPadding = (4 - remainder) % 4;
  if (padding.length > 0 && padding.length !== requiredPadding) return null;

  const decoded = Buffer.from(unpadded, "base64url");
  if (decoded.length !== expectedLength || decoded.toString("base64url") !== unpadded) return null;
  return decoded;
}

function isValidP256Point(point: Buffer): boolean {
  if (point.length !== 65 || point[0] !== 4) return false;
  try {
    const curve = createECDH("prime256v1");
    curve.generateKeys();
    curve.computeSecret(point);
    return true;
  } catch {
    return false;
  }
}

function isAllowedProvider(hostname: string): boolean {
  const validDnsName = hostname.length <= 253 && hostname.split(".").every((label) =>
    label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
  if (!validDnsName) return false;

  return hostname === "fcm.googleapis.com" ||
    hostname === "updates.push.services.mozilla.com" ||
    hostname === "web.push.apple.com" ||
    hostname.endsWith(".push.apple.com") ||
    hostname.endsWith(".notify.windows.com");
}

export function parseDeviceSubscription(input: unknown): DeviceSubscription {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input))
      throw new Error();

    const subscription = input as Record<string, unknown>;
    const endpoint = subscription.endpoint;
    if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH ||
      !/^https:\/\//i.test(endpoint) || endpoint.includes("#")) throw new Error();

    const authority = endpoint.match(/^https:\/\/([^/?#]*)/i)?.[1];
    if (!authority || authority.includes("@")) throw new Error();

    const url = new URL(endpoint);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !isAllowedProvider(hostname)) throw new Error();

    const keys = subscription.keys;
    if (typeof keys !== "object" || keys === null || Array.isArray(keys)) throw new Error();
    const keyValues = keys as Record<string, unknown>;
    const p256dh = decodeCanonicalBase64Url(keyValues.p256dh, 65);
    const auth = decodeCanonicalBase64Url(keyValues.auth, 16);
    if (!p256dh || !auth || !isValidP256Point(p256dh)) throw new Error();

    return {
      endpoint: url.href,
      keys: { p256dh: p256dh.toString("base64url"), auth: auth.toString("base64url") },
    };
  } catch {
    throw new Error(INVALID_SUBSCRIPTION);
  }
}

function retryTime(now: number, retryAfter: string | null): number {
  let delay = DEFAULT_RETRY_MS;
  if (retryAfter !== null) {
    const value = retryAfter.trim();
    if (/^\d+$/.test(value)) {
      const seconds = Number(value);
      delay = Number.isFinite(seconds) ? seconds * 1000 : MAX_RETRY_MS;
    } else {
      const date = Date.parse(value);
      if (Number.isFinite(date)) delay = date - now;
    }
  }
  delay = Math.min(MAX_RETRY_MS, Math.max(MIN_RETRY_MS, delay));
  return now + delay;
}

export async function sendWebPush(
  subscription: DeviceSubscription,
  payload: object,
  config: VapidConfig,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<PushDelivery> {
  let endpoint: string;
  let headers: Record<string, string>;
  let body: Buffer;
  try {
    const validated = parseDeviceSubscription(subscription);
    if (typeof payload !== "object" || payload === null || !Number.isFinite(now)) throw new Error();
    const serialized = JSON.stringify(payload);
    if (typeof serialized !== "string" || Buffer.byteLength(serialized, "utf8") > MAX_PAYLOAD_BYTES)
      throw new Error();

    const request = generateRequestDetails(validated, serialized, {
      vapidDetails: config,
      contentEncoding: "aes128gcm",
      TTL: 3600,
      urgency: "normal",
    });
    if (!request.body) throw new Error();
    endpoint = request.endpoint;
    headers = request.headers;
    body = request.body;
  } catch {
    throw new Error(PREPARATION_ERROR);
  }

  try {
    const response = await fetcher(endpoint, {
      method: "POST",
      headers,
      body: body as unknown as BodyInit,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => {});
    if (response.status >= 200 && response.status <= 299) return { kind: "accepted" };
    if (response.status === 404 || response.status === 410) return { kind: "expired" };
    if (response.status === 429 || (response.status >= 500 && response.status <= 599)) {
      let retryAfter: string | null = null;
      try {
        retryAfter = response.headers.get("Retry-After");
      } catch {
        // Treat an unreadable header as absent and use the bounded default.
      }
      return { kind: "retry", retryAt: retryTime(now, retryAfter) };
    }
    return { kind: "rejected", status: response.status };
  } catch {
    return { kind: "retry", retryAt: retryTime(now, null) };
  }
}
