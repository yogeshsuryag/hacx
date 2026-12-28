import assert from "node:assert/strict";
import test from "node:test";
import { findOne, listFind, putFind } from "../db/find.ts";
import { FindError, getFindLinks, validateFindProfile } from "../lib/find.ts";
import { readFind, writeFind } from "../lib/find-store.ts";
import { sqliteD1 } from "./sqlite-d1.ts";

const base = (overrides: Record<string, unknown> = {}) => ({
  role: "Builder",
  headline: "Shipping local-first developer tools",
  lookingFor: "Early users",
  topics: ["Developer tools"],
  stages: ["Bootstrapped"],
  company: "Studio",
  location: "Remote",
  url: "https://studio.example",
  ...overrides,
});

function rejects(run: () => unknown, pattern: RegExp) {
  assert.throws(
    run,
    (error: unknown) => error instanceof FindError && error.status === 400 && pattern.test(error.message),
  );
}

test("optional proof-of-work links stay omitted when absent or cleared", async () => {
  const { db, sql } = sqliteD1();
  try {
    const legacy = validateFindProfile(base(), "alice", 10);
    assert.equal("githubUrl" in legacy, false);
    assert.equal("portfolioUrl" in legacy, false);
    assert.equal("productUrl" in legacy, false);

    // Simulate a legacy row written before 0014_find_links.sql columns are populated.
    sql.prepare(`INSERT INTO find_profiles
      (username, role, company, headline, looking_for, topics, stages, location, url, updated)
      VALUES ('legacy', 'Builder', '', 'Old row', 'Peers', '["AI"]', '[]', '', 'https://legacy.example', 5)`).run();
    const row = await findOne(db, "legacy");
    assert.ok(row);
    assert.equal("githubUrl" in row, false);
    assert.equal("portfolioUrl" in row, false);
    assert.equal("productUrl" in row, false);
    assert.deepEqual(getFindLinks(row), [
      { kind: "website", label: "Website", href: "https://legacy.example/", display: "legacy.example" },
    ]);

    const published = await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: base({
        githubUrl: "  https://github.com/alice/tool  ",
        portfolioUrl: "  https://alice.dev  ",
        productUrl: "  https://mytool.example/launch  ",
      }),
    });
    assert.equal(published.profile?.githubUrl, "https://github.com/alice/tool");
    assert.equal(published.profile?.portfolioUrl, "https://alice.dev");
    assert.equal(published.profile?.productUrl, "https://mytool.example/launch");
    assert.deepEqual((await findOne(db, "alice"))?.githubUrl, "https://github.com/alice/tool");

    const cleared = await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: base({ githubUrl: "", portfolioUrl: "   ", productUrl: null }),
    });
    assert.equal("githubUrl" in cleared.profile!, false);
    assert.equal("portfolioUrl" in cleared.profile!, false);
    assert.equal("productUrl" in cleared.profile!, false);
    assert.equal("githubUrl" in (await findOne(db, "alice"))!, false);
  } finally {
    sql.close();
  }
});

test("legacy updates omitting link fields preserve stored links while explicit clears remove them", async () => {
  const { db, sql } = sqliteD1();
  try {
    await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: base({
        githubUrl: "https://github.com/alice/tool",
        portfolioUrl: "https://alice.dev",
        productUrl: "https://mytool.example/launch",
      }),
    });

    await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: base({ headline: "Updated from legacy client" }),
    });
    let stored = await findOne(db, "alice");
    assert.equal(stored?.headline, "Updated from legacy client");
    assert.equal(stored?.githubUrl, "https://github.com/alice/tool");
    assert.equal(stored?.portfolioUrl, "https://alice.dev");
    assert.equal(stored?.productUrl, "https://mytool.example/launch");

    await writeFind(db, "alice", {
      owner: "alice",
      action: "publish",
      profile: base({ githubUrl: "" }),
    });
    stored = await findOne(db, "alice");
    assert.equal("githubUrl" in stored!, false);
    assert.equal(stored?.portfolioUrl, "https://alice.dev");
    assert.equal(stored?.productUrl, "https://mytool.example/launch");

    await putFind(db, { ...stored!, headline: "Direct putFind omit" });
    stored = await findOne(db, "alice");
    assert.equal(stored?.headline, "Direct putFind omit");
    assert.equal(stored?.portfolioUrl, "https://alice.dev");
    assert.equal(stored?.productUrl, "https://mytool.example/launch");

    await putFind(db, { ...stored!, portfolioUrl: "" });
    stored = await findOne(db, "alice");
    assert.equal("portfolioUrl" in stored!, false);
    assert.equal(stored?.productUrl, "https://mytool.example/launch");
  } finally {
    sql.close();
  }
});

test("validates safe GitHub, portfolio, and shipped product URLs", () => {
  for (const githubUrl of [
    "https://github.com/octocat",
    "https://github.com/octocat/hello-world",
    "https://www.github.com/octocat/repo?tab=readme",
  ]) {
    assert.equal(validateFindProfile(base({ githubUrl }), "alice", 1).githubUrl, githubUrl);
  }
  for (const githubUrl of [
    "http://github.com/octocat",
    "https://github.com",
    "https://github.com/",
    "https://github.com/-invalid",
    "https://github.com/alice/..",
    "https://github.com/alice%2fbob",
    "https://github.com/alice/repo%2fother",
    "https://github.com/alice/repo%5cother",
    "https://github.com.evil.example/octocat",
    "https://evil.example/github.com/octocat",
    "https://user:pass@github.com/octocat",
    "https://github.com:8443/octocat",
    "https://github.com/octocat\t/repo",
    "javascript:alert(1)",
    "data:text/html,hi",
    "https://github.com/" + "a".repeat(282),
  ]) {
    rejects(() => validateFindProfile(base({ githubUrl }), "alice", 1), /github/i);
  }
  rejects(() => validateFindProfile(base({ githubUrl: 42 }), "alice", 1), /github/i);

  for (const link of [
    "https://alice.dev",
    "http://example.com/app",
    "https://sub.example.co.uk:8443/work?v=1#top",
  ]) {
    const profile = validateFindProfile(base({ portfolioUrl: link, productUrl: link }), "alice", 1);
    assert.equal(profile.portfolioUrl, link);
    assert.equal(profile.productUrl, link);
  }
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "vbscript:msgbox(1)",
    "ftp://example.com",
    "mailto:alice@example.com",
    "//example.com",
    "example.com",
    "http://localhost",
    "http://localhost.",
    "http://app.localhost",
    "http://box.local",
    "http://box.local.",
    "http://intranet",
    "http://127.0.0.1",
    "http://127.0.0.1.",
    "http://10.0.0.5",
    "http://100.64.0.1",
    "http://172.16.0.1",
    "http://192.168.1.1",
    "http://169.254.169.254",
    "http://[::1]",
    "https://user:pass@example.com",
    "https://example.com/\tbad",
    "https://example.com/" + "a".repeat(281),
  ]) {
    rejects(() => validateFindProfile(base({ portfolioUrl: bad }), "alice", 1), /portfolio/i);
    rejects(() => validateFindProfile(base({ productUrl: bad }), "alice", 1), /shipped product/i);
  }
});

test("directory search matches stored links without breaking exact @handle lookup", async () => {
  const { db, sql } = sqliteD1();
  try {
    await putFind(db, validateFindProfile(base({
      githubUrl: "https://github.com/alice/fastgrep",
      portfolioUrl: "https://alicedev.example",
      productUrl: "https://shipped.example/app",
    }), "alice", 100));
    await putFind(db, validateFindProfile(base({
      githubUrl: "https://github.com/bob/other",
    }), "bob", 90));

    const search = async (q: string) => (await listFind(db, { role: "", topic: "", stage: "", q, page: 0 })).profiles.map((p) => p.username);
    assert.deepEqual(await search("fastgrep"), ["alice"]);
    assert.deepEqual(await search("alicedev.example"), ["alice"]);
    assert.deepEqual(await search("shipped.example"), ["alice"]);
    assert.deepEqual(await readFind(db, new URLSearchParams("q=%40fastgrep")), { profiles: [], more: false });
  } finally {
    sql.close();
  }
});

test("getFindLinks orders, deduplicates, and filters unsafe or malformed stored links", () => {
  assert.deepEqual(getFindLinks({
    githubUrl: "https://www.github.com/octocat/repo",
    portfolioUrl: "https://alice.dev",
    productUrl: "https://mytool.example/launch",
    url: "https://alice.dev/",
  }), [
    { kind: "github", label: "GitHub", href: "https://github.com/octocat/repo", display: "octocat/repo" },
    { kind: "portfolio", label: "Portfolio", href: "https://alice.dev/", display: "alice.dev" },
    { kind: "product", label: "Shipped product", href: "https://mytool.example/launch", display: "mytool.example" },
  ]);

  assert.deepEqual(getFindLinks({
    githubUrl: "https://www.github.com/octocat/repo",
    url: "https://github.com/octocat/repo/",
  }), [
    { kind: "github", label: "GitHub", href: "https://github.com/octocat/repo", display: "octocat/repo" },
  ]);

  assert.deepEqual(getFindLinks({
    githubUrl: "https://evil.example/github.com/alice",
    portfolioUrl: "javascript:alert(1)",
    productUrl: "http://127.0.0.1:8080",
    url: "not-a-valid-url",
  }), []);

  assert.deepEqual(getFindLinks({
    url: "https://user:pass@example.com",
  }), []);
});
