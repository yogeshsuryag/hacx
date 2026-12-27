import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithRequestInFlight } from "../lib/request-inflight-context.ts";
import { upstream } from "../lib/hn.ts";
import { clearLinkCache, inspectLink } from "../lib/link-preview.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

test("upstream deduplicates within a request, isolates pending work, and retains the newer completed result", async () => {
  const oldFetch = globalThis.fetch;
  const first = deferred<Response>();
  let calls = 0;
  globalThis.fetch = async () => ++calls === 1 ? first.promise : Response.json({ version: 2 });
  const url = "https://example.test/request-isolation";
  try {
    const old = runWithRequestInFlight(() => Promise.all([upstream(url), upstream(url)]));
    assert.equal(calls, 1);
    const newer = await runWithRequestInFlight(() => upstream(url));
    assert.deepEqual(newer, { version: 2 });
    assert.equal(calls, 2);
    first.resolve(Response.json({ version: 1 }));
    assert.deepEqual(await old, [{ version: 1 }, { version: 1 }]);
    assert.deepEqual(await runWithRequestInFlight(() => upstream(url)), { version: 2 });
    assert.equal(calls, 2);
  } finally {
    first.resolve(Response.json({ version: 1 }));
    globalThis.fetch = oldFetch;
  }
});

test("link inspection isolates requests while sharing their completed cache", async () => {
  clearLinkCache();
  const first = deferred<Response>();
  let calls = 0;
  const html = (title: string) => new Response(`<html><head><title>${title}</title></head></html>`, { headers: { "content-type": "text/html" } });
  const fetcher: typeof fetch = async () => ++calls === 1 ? first.promise : html("Newer");
  const id = 987654321;
  const url = "https://example.com/article";
  try {
    const old = runWithRequestInFlight(() => Promise.all([inspectLink(id, url, fetcher), inspectLink(id, url, fetcher)]));
    // inspectLink first awaits the optional persistent cache lookup.
    await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal((await runWithRequestInFlight(() => inspectLink(id, url, fetcher))).preview.title, "Newer");
    assert.equal(calls, 2);
    first.resolve(html("Older"));
    assert.deepEqual((await old).map(result => result.preview.title), ["Older", "Older"]);
    assert.equal((await runWithRequestInFlight(() => inspectLink(id, url, fetcher))).preview.title, "Newer");
    assert.equal(calls, 2);
  } finally {
    first.resolve(html("Older"));
    clearLinkCache();
  }
});
