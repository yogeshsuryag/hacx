export const PUSH_STORE_VERSION = 1;
/** @typedef {{owner:string|null,revision:string,enabled:boolean,device:string|null,registered:number|null}} PushState */
function validState(state) {
  return state && typeof state.revision === "string" && /^[a-f0-9-]{36}$/.test(state.revision) &&
    typeof state.enabled === "boolean" && (state.owner === null || (typeof state.owner === "string" && /^[\w-]{1,32}$/.test(state.owner))) &&
    (state.device === null || (typeof state.device === "string" && /^[a-f0-9]{64}$/.test(state.device))) &&
    (state.registered === null || (Number.isSafeInteger(state.registered) && state.registered > 0)) &&
    (!state.enabled || (state.owner && state.device && state.registered)) ? state : null;
}

function openStore() {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open("hacx-push", 1); }
    catch { reject(new Error("Device notification storage is unavailable.")); return; }
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("state");
      db.createObjectStore("seen", { keyPath: "key" }).createIndex("expires", "expires");
    };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(new Error("Device notification storage is unavailable."));
    request.onblocked = () => { blocked = true; reject(new Error("Close other Hacx windows and try again.")); };
  });
}

/** @returns {Promise<PushState|null>} */
export async function readPushState() {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("state"), request = tx.objectStore("state").get("device");
      request.onsuccess = () => {
        const state = request.result;
        resolve(validState(state));
      };
      tx.onabort = tx.onerror = () => reject(new Error("Device notification storage is unavailable."));
    });
  } finally { db.close(); }
}

/** @param {(current:PushState|null)=>PushState|null} change @returns {Promise<PushState|null>} */
async function changeState(change) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite"), store = tx.objectStore("state");
      const read = store.get("device");
      let next = null;
      read.onsuccess = () => {
        next = change(validState(read.result));
        if (next) store.put(next, "device");
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = tx.onerror = () => reject(new Error("Device notification storage is unavailable."));
    });
  } finally { db.close(); }
}

/** @param {string|null} owner @param {string|null} expectedRevision */
export function setPushIdentity(owner, expectedRevision) {
  if (owner !== null && (typeof owner !== "string" || !/^[\w-]{1,32}$/.test(owner)))
    return Promise.reject(new Error("Invalid notification account."));
  return changeState(current => {
    if ((current?.revision || null) !== expectedRevision) return null;
    if (current?.owner === owner) return current;
    return { owner, revision: crypto.randomUUID(), enabled: false, device: null, registered: null };
  });
}

/** @param {string} owner @param {string} expectedRevision @param {string} device @param {number} registered */
export function enablePushState(owner, expectedRevision, device, registered) {
  if (!/^[a-f0-9]{64}$/.test(device) || !Number.isSafeInteger(registered) || registered <= 0)
    return Promise.reject(new Error("Invalid device registration."));
  return changeState(current => current?.owner === owner && current.revision === expectedRevision
    ? { owner, revision: crypto.randomUUID(), enabled: true, device, registered } : null);
}

/** @param {string} owner @param {string} [expectedRevision] */
export function disablePushState(owner, expectedRevision) {
  return changeState(current => current?.owner === owner &&
    (expectedRevision === undefined || current.revision === expectedRevision)
    ? { ...current, revision: crypto.randomUUID(), enabled: false } : null);
}

/** @param {string[]} keys @param {number} now @returns {Promise<string[]>} */
export async function unseenPushKeys(keys, now) {
  const requested = [...new Set(keys)];
  if (!requested.length) return [];
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("seen"), store = tx.objectStore("seen");
      const unseen = new Set(requested);
      for (const key of requested) {
        const read = store.get(key);
        read.onsuccess = () => {
          if (read.result && read.result.expires > now) unseen.delete(key);
        };
      }
      tx.oncomplete = () => resolve(requested.filter(key => unseen.has(key)));
      tx.onabort = tx.onerror = () => reject(new Error("Device notification storage is unavailable."));
    });
  } finally { db.close(); }
}

/** @param {string} key @param {number} now @returns {Promise<boolean>} */
export async function seenPush(key, now) {
  return !(await unseenPushKeys([key], now)).includes(key);
}

/** @param {string[]} keys @param {number} now */
export async function markPushesSeen(keys, now) {
  const unique = [...new Set(keys)];
  if (!unique.length) return;
  const db = await openStore();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("seen", "readwrite"), store = tx.objectStore("seen");
      for (const key of unique) store.put({ key, expires: now + 172800000 });
      const old = store.index("expires").openCursor(IDBKeyRange.upperBound(now));
      let removed = 0;
      old.onsuccess = () => {
        const cursor = old.result;
        if (cursor && removed++ < 100) { cursor.delete(); cursor.continue(); }
      };
      tx.oncomplete = () => resolve(undefined);
      tx.onabort = tx.onerror = () => reject(new Error("Device notification storage is unavailable."));
    });
  } finally { db.close(); }
}

/** @param {string} key @param {number} now */
export function markPushSeen(key, now) {
  return markPushesSeen([key], now);
}
