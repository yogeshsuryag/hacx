type KeySet = { current: string; previous?: string };

async function key(secret: string, usage: KeyUsage[]) {
  if (!/^[a-f0-9]{64}$/.test(secret))
    throw new Error("Secure session storage is not configured.");
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(secret.match(/../g)!, (x) => parseInt(x, 16)),
    { name: "AES-GCM" },
    false,
    usage,
  );
}

type KeyUsage = "encrypt" | "decrypt";
const encode = (bytes: Uint8Array) => [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
async function keyId(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(secret.match(/../g) || [], (x) => parseInt(x, 16)));
  return encode(new Uint8Array(digest));
}
const decode = (value: string) => Uint8Array.from(value.match(/../g)!, (x) => parseInt(x, 16));

export async function seal(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(secret, ["encrypt"]),
    new TextEncoder().encode(value),
  );
  return `v1:${await keyId(secret)}:${encode(new Uint8Array([...iv, ...new Uint8Array(encrypted)]))}`;
}

export async function unsealWithRotation(value: string, keys: KeySet) {
  const versioned = value.startsWith("v1:");
  const match = versioned ? /^v1:([a-f0-9]{64}):([a-f0-9]+)$/.exec(value) : null;
  if ((versioned && !match) || (!versioned && !/^[a-f0-9]+$/.test(value)))
    throw new Error("Your session expired. Please sign in again.");
  const ciphertext = match?.[2] || value;
  if (ciphertext.length < 58) throw new Error("Your session expired. Please sign in again.");
  const currentId = await keyId(keys.current);
  const previousId = keys.previous ? await keyId(keys.previous) : null;
  const candidates = versioned
    ? match?.[1] === currentId ? [keys.current] : match?.[1] === previousId && keys.previous ? [keys.previous] : []
    : [keys.current, ...(keys.previous ? [keys.previous] : [])];
  if (!candidates.length) throw new Error("Your session expired. Please sign in again.");
  const bytes = decode(ciphertext);
  for (const secret of candidates) {
    try {
      const raw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12) },
        await key(secret, ["decrypt"]),
        bytes.slice(12),
      );
      return { value: new TextDecoder().decode(raw), needsReseal: !versioned || secret !== keys.current };
    } catch {
      // Try the optional previous key for legacy ciphertext without an embedded key ID.
    }
  }
  throw new Error("Your session expired. Please sign in again.");
}

export async function unseal(value: string, secret: string, previous?: string) {
  return (await unsealWithRotation(value, { current: secret, previous })).value;
}
