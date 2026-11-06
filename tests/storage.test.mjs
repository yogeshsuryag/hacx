import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { seal } from "../lib/session-crypto.ts";
const base = process.env.HACX_BASE_URL || "http://127.0.0.1:5173";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname))
  throw new Error("Storage fixture tests are local-only.");
function sql(statement) {
  const dir = mkdtempSync(join(tmpdir(), "hacx-test-"));
  try {
    const path = join(dir, "fixture.sql");
    writeFileSync(path, statement);
    const r = spawnSync(
      process.execPath,
      [
        "--import",
        "./scripts/sites-env.mjs",
        "./node_modules/wrangler/bin/wrangler.js",
        "d1",
        "execute",
        "DB",
        "--local",
        "--config",
        "dist/server/wrangler.json",
        "--persist-to",
        ".wrangler/state",
        "--file",
        path,
      ],
      { encoding: "utf8" },
    );
    if (r.status !== 0) throw new Error("Local fixture setup failed.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
test("two devices sync personal state, and other accounts cannot change it", async () => {
  const key = readFileSync(".dev.vars", "utf8").match(
    /^HN_SESSION_KEY=(.+)$/m,
  )?.[1];
  assert.ok(key, "Local session key is required.");
  const name = "qa_" + randomBytes(5).toString("hex"),
    other = name + "_other",
    tokens = [
      randomBytes(32).toString("hex"),
      randomBytes(32).toString("hex"),
      randomBytes(32).toString("hex"),
    ];
  const encrypted = await seal("user=local_fixture&not_a_real_hn_session", key);
  sql(
    tokens
      .map(
        (t, i) =>
          `INSERT INTO sessions VALUES ('${createHash("sha256").update(t).digest("hex")}','${i === 2 ? other : name}','${encrypted}',${Date.now() + 120000});`,
      )
      .join("\n"),
  );
  const call = async (token, path, body) => {
    const r = await fetch(base + path, {
      headers: {
        Cookie: `hacx_session=${token}`,
        Origin: base,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, data: await r.json() };
  };
  try {
    const auth = await call(tokens[0], "/api/account");
    assert.equal(auth.data.user?.id, name);
    assert.equal((await call(tokens[2], `/api/notifications?owner=${name}`)).status, 401);
    for (const query of ["beforeTime=1", "through=999999999999", "after=10&scan=p1", "scan=t1"]) {
      const invalid = await call(tokens[0], `/api/notifications?owner=${name}&${query}`);
      assert.equal(invalid.status, 400);
      assert.equal(invalid.data.items, undefined);
    }
    const authorSwitched = await call(tokens[2], `/api/account/manage?owner=${name}&id=1`);
    assert.equal(authorSwitched.status,401);
    const authorInvalid = await call(tokens[0], `/api/account/manage?owner=${name}&id=-1`);
    assert.equal(authorInvalid.status,400);
    const authorChanged = await call(tokens[2], "/api/account/manage",{action:"edit",owner:name,id:1,fields:{text:"x"},original:{text:"y"}});
    assert.equal(authorChanged.status,401);
    const publicationKey = randomUUID();
    const publication = {owner:name,key:publicationKey,input:{action:"reply",id:1,text:"Local fixture, never sent to HN"},check:true};
    const checks = await Promise.all([call(tokens[0],"/api/account/publish",publication),call(tokens[1],"/api/account/publish",publication)]);
    assert.ok(checks.every(result=>result.status===200&&result.data.status==="not_sent"));
    const lateSender = await call(tokens[0],"/api/account/publish",{...publication,check:false});
    assert.equal(lateSender.data.status,"not_sent");
    const wrongPayload = await call(tokens[0],"/api/account/publish",{...publication,input:{action:"reply",id:1,text:"Different fixture"}});
    assert.equal(wrongPayload.status,409);
    const wrongOwner = await call(tokens[2],"/api/account/publish",{...publication,owner:other});
    assert.equal(wrongOwner.status,401);
    const noReplies = await call(tokens[0], `/api/notifications?owner=${name}`);
    assert.equal(noReplies.status, 200);
    assert.deepEqual(noReplies.data.items, []);
    assert.equal(noReplies.data.nextScan, undefined);
    const feed = await fetch(base + "/api/hn?feed=top").then((r) => r.json()),
      item = feed.items[0];
    assert.equal(
      (
        await call(tokens[0], "/api/social", {
          kind: "bookmark",
          target: String(item.id),
          data: item,
          owner: name,
        })
      ).status,
      200,
    );
    const second = await call(tokens[1], `/api/social?owner=${name}`);
    const switched = await call(tokens[2], `/api/social?owner=${name}`);
    assert.equal(switched.status, 401);
    assert.equal(switched.data.saved, undefined);
    assert.ok(second.data.saved.some((s) => s.target === String(item.id)));
    const restored = second.data.saved.find(
      (s) => s.kind === "bookmark" && s.target === String(item.id),
    );
    assert.equal(restored.data.id, item.id);
    assert.equal(restored.data.title, item.title);
    assert.equal(restored.data.url, item.url);
    assert.equal(
      (
        await call(tokens[2], "/api/social", {
          kind: "bookmark",
          target: String(item.id),
          data: item,
          owner: name,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call(tokens[2], "/api/account", {
          action: "vote",
          id: item.id,
          owner: name,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call(tokens[0], "/api/social", {
          action: "preferences",
          preferences: { theme: "dark", interests: ["Science"], compact: true },
        })
      ).status,
      200,
    );
    const prefs = await call(tokens[1], "/api/social");
    assert.equal(prefs.data.preferences.theme, "dark");
    assert.deepEqual(prefs.data.preferences.interests, ["Science"]);
    assert.equal(
      (
        await call(tokens[0], "/api/social", {
          action: "quote",
          id: item.id,
          text: "Local integration test.",
        })
      ).status,
      200,
    );
    let quotes = await call(tokens[0], `/api/social?profile=${name}`);
    assert.equal(quotes.data.posts.length, 1);
    const id = quotes.data.posts[0].id;
    await call(tokens[2], "/api/social", { action: "deletePost", id });
    quotes = await call(tokens[0], `/api/social?profile=${name}`);
    assert.equal(quotes.data.posts.length, 1);
    await call(tokens[1], "/api/social", { action: "deletePost", id });
    quotes = await call(tokens[0], `/api/social?profile=${name}`);
    assert.equal(quotes.data.posts.length, 0);
    await call(tokens[1], "/api/social", {
      kind: "bookmark",
      target: String(item.id),
      remove: true,
    });
    assert.equal((await call(tokens[0], "/api/social")).data.saved.length, 0);
    await call(tokens[0], "/api/account", { action: "logout" });
    assert.equal((await call(tokens[0], "/api/account")).data.user, null);
  } finally {
    sql(
      `DELETE FROM sessions WHERE username IN ('${name}','${other}'); DELETE FROM saved WHERE username IN ('${name}','${other}'); DELETE FROM profiles WHERE username IN ('${name}','${other}'); DELETE FROM posts WHERE username IN ('${name}','${other}'); DELETE FROM publication_receipts WHERE username IN ('${name}','${other}');`,
    );
  }
});
