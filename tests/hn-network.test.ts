import { test } from "node:test";
import assert from "node:assert/strict";
import { type ThreadNode, upstream, getItems, getThread, continueThread } from "../lib/hn.ts";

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

test("HN reads identify Hacx and honor bounded Retry-After for at most one retry", async () => {
  const original = globalThis.fetch;
  const url = "https://example.test/retry-after";
  let calls = 0;
  try {
    globalThis.fetch = async (_input, init) => {
      calls++;
      assert.ok((new Headers(init?.headers).get("User-Agent") || "").startsWith("Hacx/1.0"));
      return calls === 1 ? new Response("", { status: 429, headers: { "Retry-After": "0" } }) : Response.json({ ok: true });
    };
    assert.deepEqual(await upstream(url), { ok: true });
    assert.equal(calls, 2);

    calls = 0;
    const started = Date.now();
    globalThis.fetch = async () => {
      calls++;
      return new Response("", { status: 503, headers: { "Retry-After": "120" } });
    };
    await assert.rejects(upstream(url + "-capped"), /503/);
    assert.equal(calls, 2);
    assert.ok(Date.now() - started < 2600, "Retry-After delay is capped at two seconds");
  } finally { globalThis.fetch = original; }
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


test("thread assembly stays within the subrequest budget and exposes truncated branches", async () => {
  const original = globalThis.fetch;
  const fetched: number[] = [];
  const rootId = 810001;
  globalThis.fetch = async input => {
    const id = Number(String(input).match(/item\/(\d+)\.json/)?.[1]);
    fetched.push(id);
    const kids = id === rootId ? Array.from({ length: 40 }, (_, index) => rootId + index + 1)
      : id < rootId + 7 ? Array.from({ length: 12 }, (_, index) => rootId + 100 + (id - rootId) * 12 + index)
      : id < rootId + 1200 ? [id + 1000] : [];
    return Response.json({ id, type: id === rootId ? "story" : "comment", time: 1, kids });
  };
  try {
    const thread = await getThread(rootId, true);
    assert.ok(thread);
    assert.ok(fetched.length <= 50, `made ${fetched.length} upstream attempts`);
    assert.ok(thread.more, "root exposes a continuation cursor");
    const visit = (node: ThreadNode, depth: number) => {
      assert.ok(depth <= 3);
      if (depth === 3) assert.ok(node.more, "depth-capped branch exposes a cursor");
      node.children.forEach(child => visit(child, depth + 1));
    };
    thread.children.forEach(child => visit(child, 1));
  } finally { globalThis.fetch = original; }
});

test("thread cursors continue from the next child without repeating prior children", async () => {
  const original = globalThis.fetch;
  const parentId = 820001;
  const fetched: number[] = [];
  globalThis.fetch = async input => {
    const id = Number(String(input).match(/item\/(\d+)\.json/)?.[1]);
    fetched.push(id);
    return Response.json({ id, type: id === parentId ? "story" : "comment", time: 1, kids: id === parentId ? Array.from({ length: 40 }, (_, i) => parentId + i + 1) : [] });
  };
  try {
    const next = await continueThread(`thread:${parentId}:6`, true);
    assert.equal(next?.children.length, 23);
    assert.equal(next?.children[0].item.id, parentId + 7);
    assert.equal(next?.more, `thread:${parentId}:29`);
    assert.ok(fetched.length <= 48);
    assert.equal(await continueThread("thread:0:0", true), null);
  } finally { globalThis.fetch = original; }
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

test("item pages pipeline up to 6 reads without chunk barriers and keep request order", async () => {
  const original = globalThis.fetch;
  let inFlight = 0;
  let maxInFlight = 0;
  const started = Date.now();
  globalThis.fetch = async input => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const id = Number(String(input).match(/item\/(\d+)\.json/)?.[1]);
    // Slow first item must not block items 7-12 behind a wave barrier.
    await new Promise((resolve) => setTimeout(resolve, id === 90001 ? 110 : 20));
    inFlight--;
    return Response.json({ id, type: "story", time: 1 });
  };
  try {
    const ids = Array.from({ length: 12 }, (_, index) => 90001 + index);
    const items = await getItems(ids, true);
    assert.deepEqual(items.map((item) => item.id), ids);
    assert.equal(maxInFlight, 6, `expected Workers concurrency cap of 6, saw ${maxInFlight}`);
    assert.ok(Date.now() - started < 160, "slow first item must not block the second wave");
  } finally { globalThis.fetch = original; }
});

test("thread replies at one depth load together", async () => {
  const original = globalThis.fetch;
  let inFlight = 0;
  let maxInFlight = 0;
  const rootId = 830001;
  globalThis.fetch = async input => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 25));
    inFlight--;
    const id = Number(String(input).match(/item\/(\d+)\.json/)?.[1]);
    const kids = id === rootId
      ? [1, 2, 3, 4, 5, 6].map((n) => rootId + n)
      : id <= rootId + 6 ? [id * 10, id * 10 + 1] : [];
    return Response.json({ id, type: id === rootId ? "story" : "comment", time: 1, kids });
  };
  try {
    const started = Date.now();
    const thread = await getThread(rootId, true);
    assert.equal(thread?.children.length, 6);
    assert.equal(thread?.children[0].children.length, 2);
    assert.equal(thread?.children[5].children[1].item.id, (rootId + 6) * 10 + 1);
    assert.ok(maxInFlight >= 12, `same-depth replies were fetched ${maxInFlight} at a time`);
    assert.ok(Date.now() - started < 200, "a depth must not fetch one reply after another");
  } finally { globalThis.fetch = original; }
});
