import { test } from "node:test";
import assert from "node:assert/strict";
import { upstream, getItems } from "../lib/hn.ts";

test("concurrent readers share a request and recover from a temporary upstream failure", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? new Response("", { status: 503 })
      : Response.json({ id: 123 });
  };
  try {
    const values = await Promise.all([
      upstream("https://example.test/retry"),
      upstream("https://example.test/retry"),
    ]);
    assert.deepEqual(values, [{ id: 123 }, { id: 123 }]);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("a recent cached response remains usable during an outage", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ id: 456 });
    await upstream("https://example.test/stale", 0);
    globalThis.fetch = async () => {
      throw new TypeError("Network failed");
    };
    assert.deepEqual(await upstream("https://example.test/stale"), { id: 456 });
  } finally {
    globalThis.fetch = original;
  }
});

test("permanent errors and old cached data remain errors", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response("", { status: 404 });
    };
    await assert.rejects(upstream("https://example.test/missing"), /404/);
    assert.equal(calls, 1);
    globalThis.fetch = async () => Response.json({ id: 789 });
    await upstream("https://example.test/expired", -600001);
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(upstream("https://example.test/expired"), /503/);
  } finally {
    globalThis.fetch = original;
  }
});


test("fresh reads bypass a cached thread and never disguise an outage with old replies", async () => {
  const original = globalThis.fetch;
  const url = "https://example.test/after-publication";
  try {
    globalThis.fetch = async () => Response.json({ replies: [] });
    await upstream(url);
    globalThis.fetch = async () => Response.json({ replies: [123] });
    assert.deepEqual(await upstream(url, 60000, true), { replies: [123] });
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(upstream(url, 60000, true), /503/);
    assert.deepEqual(await upstream(url), { replies: [123] });
  } finally {
    globalThis.fetch = original;
  }
});


test("deleted comment placeholders retain descendants while feeds still filter them", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async input => {
    const id = Number(String(input).match(/item\/(\d+)\.json/)?.[1]);
    return Response.json(id === 70001 ? { id, type:"comment", deleted:true, kids:[70004] }
      : id === 70002 ? { id, type:"comment", dead:true, kids:[70005] }
      : { id, type:"story", deleted:true });
  };
  try {
    assert.deepEqual(await getItems([70001,70002,70003],true),[]);
    const comments = await getItems([70001,70002,70003],true,{includeDeletedComments:true});
    assert.deepEqual(comments.map(item => item.id),[70001]);
    assert.deepEqual(comments[0].kids,[70004]);
    assert.equal(comments[0].text,undefined);
  } finally { globalThis.fetch = original; }
});
