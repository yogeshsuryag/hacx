// Guard: production code must read live Hacker News only. Fixture/e2e paths
// exist solely behind dev-only gates; this test fails if that ever leaks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { e2eAuthEnabled } from "../lib/e2e-auth.ts";
import { hnFixtureUrl } from "../lib/hn.ts";

// fileURLToPath decodes spaces in the worktree path (URL.pathname does not).
const root = fileURLToPath(new URL("..", import.meta.url));
const sourceDirs = ["app", "components", "lib", "hooks", "worker"];
function files(dir: string): string[] {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full).flatMap(name => {
    const path = join(full, name);
    return statSync(path).isDirectory() ? files(join(dir, name)) : /\.(tsx?|mts|mjs|js)$/.test(name) ? [join(dir, name)] : [];
  });
}
const sources = sourceDirs.flatMap(files).map(path => ({ path, text: readFileSync(join(root, path), "utf8") }));

test("app code never imports test fixtures or scripts", () => {
  const bad = sources.filter(s => /from\s+["'][^"']*(scripts\/hn-fixture|tests\/|\/fixtures\/)[^"']*["']/.test(s.text));
  assert.deepEqual(bad.map(s => s.path), []);
});

test("no hardcoded HN usernames as defaults", () => {
  // A literal username fallback ("|| 'dang'", "?? 'pg'") is how the Profile tab showed someone else.
  const bad = sources.filter(s => /(\|\||\?\?)\s*["'](dang|pg|fixture|whoishiring)["']/.test(s.text));
  assert.deepEqual(bad.map(s => s.path), []);
  // The only "fixture" username lives in the dev-gated e2e session helper.
  const fixtureUsers = sources.filter(s => /username:\s*["']fixture["']/.test(s.text)).map(s => s.path);
  assert.deepEqual(fixtureUsers, ["lib/account.ts"]);
});

test("fixture env bindings are only read behind the dev-only e2e session", () => {
  for (const s of sources.filter(s => s.text.includes("HACX_HN_FIXTURE_URL") && !s.path.endsWith(".d.ts"))) {
    assert.match(s.text, /e2eSession\(|configureHnFixture\(env\.HACX_HN_FIXTURE_URL, import\.meta\.env\.DEV\)/, `${s.path} reads HACX_HN_FIXTURE_URL without a dev-only gate`);
  }
  assert.equal(e2eAuthEnabled("1", false), false, "e2e auth must be off outside dev");
  assert.equal(hnFixtureUrl("https://hacker-news.firebaseio.com/v0/topstories.json", "http://127.0.0.1:4179", false), "https://hacker-news.firebaseio.com/v0/topstories.json");
});

test("production wrangler config carries no e2e or fixture vars", () => {
  const config = readFileSync(join(root, "wrangler.app.jsonc"), "utf8");
  assert.doesNotMatch(config, /HACX_E2E_AUTH|HACX_HN_FIXTURE_URL|127\.0\.0\.1|localhost/);
  const vite = readFileSync(join(root, "vite.config.ts"), "utf8");
  assert.match(vite, /command === "serve" && process\.env\.HACX_E2E === "1"/, "fixture vars must stay limited to the e2e dev server");
});

test("live HN sources are the real APIs", () => {
  const api = readFileSync(join(root, "app/api/hn/route.ts"), "utf8") + readFileSync(join(root, "lib/hn.ts"), "utf8");
  assert.match(api, /https:\/\/hacker-news\.firebaseio\.com\/v0\//);
  assert.match(api, /https:\/\/hn\.algolia\.com\/api\/v1\//);
});

test("built client bundle (when present) contains no fixture data", () => {
  const dist = join(root, "dist/client");
  if (!existsSync(dist)) return; // clean tree: nothing built yet
  const chunks = files("dist/client").filter(p => p.endsWith(".js"));
  const bad = chunks.filter(p => /Fixture story|hn-fixture|127\.0\.0\.1:4\d{3}/.test(readFileSync(join(root, p), "utf8")));
  assert.deepEqual(bad, []);
});
