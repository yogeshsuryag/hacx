import { test } from "node:test";
import assert from "node:assert/strict";
import { read, memory, invalidatePublicReads } from "../lib/client.ts";

test("a forced discussion refresh waits out an older read and bypasses every public cache", async () => {
  const original = globalThis.fetch;
  const requests: { url: string; cache?: RequestCache }[] = [];
  let release!: (response: Response) => void;
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), cache: init?.cache });
    if (requests.length === 1)
      return new Promise<Response>((resolve) => { release = resolve; });
    return Response.json({ comments: [{ id: 2 }] });
  };
  try {
    const url = "/api/hn?action=item&id=1";
    const older = read(url);
    const refreshed = read(url, true);
    release(Response.json({ comments: [] }));
    await older;
    assert.deepEqual(await refreshed, { comments: [{ id: 2 }] });
    assert.deepEqual(requests, [
      { url, cache: undefined },
      { url: `${url}&refresh=1`, cache: "no-store" },
    ]);
    assert.deepEqual(memory.get(url)?.data, { comments: [{ id: 2 }] });
  } finally {
    globalThis.fetch = original;
    memory.clear();
  }
});

test("publishing invalidates cached public reads once, while later browsing stays cached", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => Response.json({ revision: ++calls });
  try {
    const url = "/api/hn?action=item&id=3";
    await read(url);
    invalidatePublicReads(3);
    assert.deepEqual(await read(url), { revision: 2 });
    assert.deepEqual(await read(url), { revision: 2 });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    memory.clear();
  }
});
