import { test } from "node:test";
import assert from "node:assert/strict";
const base = process.env.HACX_BASE_URL || "http://127.0.0.1:5173";
test("real feed, archive and discussion endpoints return HN data", async () => {
  const r = await fetch(`${base}/api/hn?feed=top&page=0`);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.ok(data.items.length > 0);
  assert.ok(
    data.items.every((i) => Number.isSafeInteger(i.id) && i.title && i.by),
  );
  const post = await fetch(
    `${base}/api/hn?action=item&id=${data.items[0].id}`,
  ).then((r) => r.json());
  assert.equal(post.item.id, data.items[0].id);
  assert.ok(Array.isArray(post.comments));
  assert.equal(post.loaded, Math.min(30, post.item.kids?.length || 0));
  const fresh = await fetch(`${base}/api/hn?action=children&ids=${data.items[0].id}&refresh=1`);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers.get("cache-control"), "no-store");
  assert.equal((await fresh.json()).items[0].id, data.items[0].id);
  const search = await fetch(`${base}/api/hn?action=search&q=SQLite`).then(
    (r) => r.json(),
  );
  assert.ok(search.total > 0);
  assert.ok(search.items.length > 0);
});
test("invalid identifiers and unsupported feeds are rejected", async () => {
  for (const path of [
    "/api/hn?action=item&id=-1",
    "/api/hn?action=user&name=../admin",
    "/api/hn?feed=unknown",
  ])
    assert.equal((await fetch(base + path)).status, 400);
});
test("account responses are private, and mutations require same-origin authenticated requests", async () => {
  const state = await fetch(`${base}/api/account`);
  assert.equal(state.headers.get("cache-control"), "no-store");
  assert.deepEqual(await state.json(), { user: null });
  for (const query of ["item=126809", "item=126809&owner=pg"]) {
    const privateVotes = await fetch(`${base}/api/account?${query}`);
    assert.equal(privateVotes.status, 401);
    assert.equal(privateVotes.headers.get("cache-control"), "no-store");
    await privateVotes.arrayBuffer();
  }
  const request = async (path, body, origin = base) => {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body,
    });
    // Release the response stream before reusing the local Worker's HTTP connection.
    await response.arrayBuffer();
    return response;
  };
  assert.ok(
    [400, 403].includes(
      (
        await request(
          "/api/account",
          '{"action":"vote","id":1}',
          "https://evil.example",
        )
      ).status,
    ),
  );
  assert.equal(
    (await request("/api/account", '{"action":"vote","id":1}')).status,
    401,
  );
  const pushState = await fetch(base + "/api/account/push?owner=pg");
  assert.equal(pushState.status, 401);
  assert.equal(pushState.headers.get("cache-control"), "no-store");
  await pushState.arrayBuffer();
  assert.equal((await request("/api/account/push", '{"action":"enable","owner":"pg"}')).status, 401);
  assert.equal((await request("/api/account/push", '{"action":"disable","owner":"pg"}', "https://evil.example")).status, 400);
  const dispatch = await fetch(base + "/api/push/dispatch", { method: "POST" });
  assert.equal(dispatch.status, 401);
  assert.equal(dispatch.headers.get("cache-control"), "no-store");
  await dispatch.arrayBuffer();
  assert.equal(
    (await request("/api/social", '{"kind":"bookmark","target":"1"}')).status,
    401,
  );
  assert.equal((await request("/api/account", "x".repeat(21000))).status, 400);
  assert.equal((await request("/api/account", "null")).status, 400);
  assert.equal(
    (await request("/api/account", '{"password":"secret",')).status,
    400,
  );
});
test("PWA manifest and install icons are served", async () => {
  const manifest = await fetch(base + "/manifest.webmanifest").then((r) =>
    r.json(),
  );
  assert.equal(manifest.display, "standalone");
  for (const icon of manifest.icons) {
    const r = await fetch(base + icon.src);
    assert.equal(r.status, 200);
    assert.ok(r.headers.get("content-type")?.includes("image/png"));
  }
  assert.equal((await fetch(base + "/sw.js")).status, 200);
});


test("server startup renders the remembered Home feed and explicit URLs override it", async () => {
  const remembered = await fetch(base + "/feed", { headers: { Cookie: "hacx_home_feed=ask" } });
  assert.equal(remembered.status, 200);
  const html = await remembered.text();
  assert.match(html, /data-feed="ask"/);
  assert.match(html, /<meta name="robots" content="noindex, follow"/);
  assert.ok((html.match(/data-item-id=/g) || []).length > 0);
  const explicit = await fetch(base + "/feed?feed=show", { headers: { Cookie: "hacx_home_feed=ask" } });
  assert.equal(explicit.status, 200);
  assert.match(await explicit.text(), /data-feed="show"/);

  const landing = await fetch(base + "/", { redirect: "manual" });
  assert.equal(landing.status, 200);
  const landingHtml = await landing.text();
  assert.match(landingHtml, /landing-page/);
  assert.doesNotMatch(landingHtml, /content="noindex/);

  const returning = await fetch(base + "/", { headers: { Cookie: "hacx_start_seen=1" }, redirect: "manual" });
  assert.equal(returning.status, 307);
  assert.equal(returning.headers.get("location")?.endsWith("/feed"), true);
  await returning.arrayBuffer();

  const legacy = await fetch(base + "/?feed=show", { redirect: "manual" });
  assert.equal(legacy.status, 308);
  assert.equal(legacy.headers.get("location")?.endsWith("/feed?feed=show"), true);
  await legacy.arrayBuffer();
});


test("reply discovery requires the signed-in owner and never enters public caches", async () => {
  for (const path of ["/api/notifications?owner=pg", "/api/hn?action=notifications&name=pg"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.equal(data.items, undefined);
  }
});


test("author actions require authentication and same-origin JSON requests", async () => {
  const response = await fetch(base + "/api/account/manage?id=1&owner=pg");
  assert.equal(response.status,401);
  assert.equal(response.headers.get("cache-control"),"no-store");
  for (const origin of [base,"https://evil.example"]) {
    const result = await fetch(base + "/api/account/manage",{
      method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
      body:JSON.stringify({action:"delete",id:1,owner:"pg",confirmed:true}),
    });
    assert.equal(result.status,origin===base?401:403);
    assert.equal(result.headers.get("cache-control"),"no-store");
    await result.arrayBuffer();
  }
});


test("publication attempts require the signed-in owner and same-origin JSON", async () => {
  for (const origin of [base, "https://evil.example"]) {
    const response = await fetch(base + "/api/account/publish", { method:"POST",
      headers:{Origin:origin,"Content-Type":"application/json"},
      body:JSON.stringify({owner:"pg",key:"a1111111-1111-4111-8111-111111111111",check:true,input:{action:"reply",id:1,text:"Fixture"}}),
    });
    assert.equal(response.status,origin===base?401:403);
    assert.equal(response.headers.get("cache-control"),"no-store");
    await response.arrayBuffer();
  }
});
