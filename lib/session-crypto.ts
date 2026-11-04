async function key(secret: string) {
  if (!/^[a-f0-9]{64}$/.test(secret))
    throw new Error("Secure session storage is not configured.");
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(secret.match(/../g)!, (x) => parseInt(x, 16)),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(secret),
    new TextEncoder().encode(value),
  );
  return [...iv, ...new Uint8Array(encrypted)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export async function unseal(value: string, secret: string) {
  if (!/^[a-f0-9]+$/.test(value) || value.length < 58)
    throw new Error("Your session expired. Please sign in again.");
  const bytes = Uint8Array.from(value.match(/../g)!, (x) => parseInt(x, 16));
  const raw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12) },
    await key(secret),
    bytes.slice(12),
  );
  return new TextDecoder().decode(raw);
}
