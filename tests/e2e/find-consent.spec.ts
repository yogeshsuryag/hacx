import { test, expect, type Page, type Route } from "@playwright/test";
import { sqliteD1 } from "../sqlite-d1";
import { readFind, writeFind } from "../../lib/find-store";
import { acceptConnection, endConnection, getConversation, listConnections, readConnection, requestConnection, sendMessage } from "../../lib/connections";
import { expressInterest, getInterest, listInterests, revokeInterest } from "../../lib/mutual-interest";
import { acceptWarmIntro, listWarmIntros, proposeWarmIntro } from "../../lib/warm-intros";
import { submitConnectionReport, type ConnectionReportInput } from "../../lib/connection-reports";

const url = "/feed?view=find";
const account = "fixture";
const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, json: body, headers: { "Cache-Control": "private, no-store" } });
let closeDb: (() => void) | undefined;
test.afterEach(() => { closeDb?.(); closeDb = undefined; });

// Disposable local SQLite directory with exact pathname mocks; never hits real accounts or HN.
async function setup(page: Page) {
  await page.context().addCookies([{ name: "hacx_e2e_session", value: account, url: "http://127.0.0.1" }]);
  const { db, sql } = sqliteD1();
  closeDb = () => sql.close();
  const posts = { interest: [] as Record<string, unknown>[], intro: [] as Record<string, unknown>[], report: [] as Record<string, unknown>[], social: [] as Record<string, unknown>[] };
  for (const [owner, role] of [[account, "Builder"], ["alice", "Founder"], ["bob", "Investor"]]) {
    await writeFind(db, owner, { action: "publish", owner, profile: { role, headline: "Tools for engineers", lookingFor: "Design partners", topics: ["AI"], stages: ["Seed"] } });
  }
  await page.route(u => u.pathname === "/api/account", r => json(r, r.request().method() === "GET" ? { user: { id: account } } : { error: "Unmocked." }, r.request().method() === "GET" ? 200 : 401));
  await page.route(u => u.pathname === "/api/social", r => r.request().method() === "GET"
    ? json(r, { saved: [], preferences: {}, posts: [], more: false })
    : (posts.social.push(r.request().postDataJSON()), json(r, { ok: true })));
  await page.route(u => u.pathname === "/api/find", async r => json(r, r.request().method() === "POST"
    ? await writeFind(db, account, r.request().postDataJSON())
    : await readFind(db, new URL(r.request().url()).searchParams)));
  await page.route(u => u.pathname === "/api/find/matches", r => json(r, { matches: [] }));
  await page.route(u => u.pathname === "/api/find/interest", async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    if (req.method() === "GET") return expect(q.get("owner")).toBe(account), json(r, q.has("peer") ? await getInterest(db, account, q.get("peer")) : { interests: await listInterests(db, account) });
    const b = req.postDataJSON() as { owner: string; action: string; peer: string; requestId?: string };
    expect(b.owner).toBe(account); posts.interest.push(b);
    return json(r, b.action === "express" ? await expressInterest(db, account, b.peer, b.requestId) : await revokeInterest(db, account, b.peer));
  });
  await page.route(u => u.pathname === "/api/connections", async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    if (req.method() === "GET") return expect(q.get("owner")).toBe(account), json(r, q.get("id") ? await getConversation(db, account, q.get("id")!) : { connections: await listConnections(db, account) });
    const { owner, action, id, peer, text, through, requestId } = req.postDataJSON() as { owner: string; action: string; id: string; peer: string; text: string; through: number; requestId: string };
    expect(owner).toBe(account);
    const connection = action === "request" ? await requestConnection(db, owner, peer, text, requestId)
      : action === "accept" ? await acceptConnection(db, owner, id)
      : action === "read" ? await readConnection(db, owner, id, through)
      : action === "send" ? await sendMessage(db, owner, id, text, requestId)
      : await endConnection(db, owner, id, action as "decline" | "withdraw" | "disconnect" | "block") ?? null;
    return json(r, { connection });
  });
  await page.route(u => u.pathname === "/api/connections/introductions", async r => {
    const req = r.request();
    if (req.method() === "GET") return expect(new URL(req.url()).searchParams.get("owner")).toBe(account), json(r, { introductions: await listWarmIntros(db, account) });
    const b = req.postDataJSON() as { owner: string; action: string; first?: string; second?: string; text?: string };
    expect(b.owner).toBe(account); expect(b.action).toBe("propose"); posts.intro.push(b);
    return json(r, { introductions: await proposeWarmIntro(db, account, b.first, b.second, b.text) });
  });
  await page.route(u => u.pathname === "/api/connections/report", async r => {
    const b = r.request().postDataJSON() as ConnectionReportInput & { owner: string };
    expect(b.owner).toBe(account); posts.report.push(b);
    return json(r, { report: await submitConnectionReport(db, account, b) }, 201);
  });
  return { db, sql, posts };
}

test("reversible private interest stays hidden until mutual and surfaces in Inbox without DM or follow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const fx = await setup(page);
  await page.goto(url);
  await expect(page.locator(".mobile-nav").getByRole("button")).toHaveCount(5);
  await expect(page.locator(".mobile-nav").getByRole("button").last()).toHaveAttribute("aria-label", "Find");
  const btn = page.getByRole("button", { name: "Express private interest in @alice" });
  expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await btn.click();
  const confirm = page.getByRole("dialog", { name: "Private interest" });
  await expect(confirm).toContainText("Only revealed if you both express interest.");
  expect(fx.posts.interest).toEqual([]); expect(await listInterests(fx.db, account)).toEqual([]);
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0); expect(fx.posts.interest).toEqual([]);
  await btn.click();
  await confirm.getByRole("button", { name: "Express interest" }).click();
  await expect(page.getByRole("button", { name: "Interest expressed in @alice. Remove interest" })).toHaveAttribute("aria-pressed", "true");
  expect(await getInterest(fx.db, "alice", account)).toEqual({ peer: account, interested: false, mutual: false });
  expect(await listConnections(fx.db, account)).toEqual([]);
  await expressInterest(fx.db, "alice", account);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("tab", { name: "Inbox" }).click();
  const mutual = page.getByRole("tabpanel", { name: "Inbox" }).locator(".find-mutual");
  await expect(mutual).toContainText("@alice"); await expect(mutual).toContainText("Mutual interest");
  expect((await mutual.getByRole("button", { name: "Connect with @alice" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await listConnections(fx.db, account)).toEqual([]);
  await page.getByRole("tab", { name: "People" }).click();
  await page.getByRole("button", { name: "Mutual interest with @alice. Remove interest" }).click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  expect(await listInterests(fx.db, account)).toEqual([]);
  expect(await getInterest(fx.db, "alice", account)).toEqual({ peer: account, interested: true, mutual: false });
  await page.getByRole("tab", { name: "Inbox" }).click();
  await expect(mutual).toHaveCount(0);
  expect(fx.posts.social.some(w => w.kind === "follow")).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test("warm intro propose waits for explicit submit and double opt-in without creating a DM", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ colorScheme: "dark" });
  const fx = await setup(page);
  for (const peer of ["alice", "bob"]) await acceptConnection(fx.db, account, (await requestConnection(fx.db, peer, account, `Hi from ${peer}`)).id);
  await page.goto(url + "&tab=inbox");
  await page.getByRole("button", { name: "Introduce two people" }).click();
  const dialog = page.getByRole("dialog", { name: "Introduce two people" });
  await dialog.getByLabel("First person").selectOption("alice");
  await dialog.getByLabel("Second person").selectOption("bob");
  await dialog.getByLabel("Private note").fill("Compare notes on evals.");
  expect(fx.posts.intro).toEqual([]); expect(await listWarmIntros(fx.db, account)).toEqual([]);
  await dialog.getByRole("button", { name: "Send introduction" }).click();
  await expect(dialog).toHaveCount(0);
  const row = page.locator(".warm-intros .warm-row");
  for (const text of ["@alice", "@bob", "Sent", "Compare notes on evals."]) await expect(row).toContainText(text);
  const [intro] = await listWarmIntros(fx.db, account);
  expect([intro.state, (await listWarmIntros(fx.db, "alice"))[0].state, (await listWarmIntros(fx.db, "bob"))[0].state]).toEqual(["sent", "received", "received"]);
  await acceptWarmIntro(fx.db, "alice", intro.id);
  expect([(await listWarmIntros(fx.db, account))[0].state, (await listWarmIntros(fx.db, "bob"))[0].state]).toEqual(["sent", "received"]);
  expect((await listConnections(fx.db, "alice")).map(c => c.peer)).toEqual([account]);
  await acceptWarmIntro(fx.db, "bob", intro.id);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(row).toHaveAttribute("data-state", "ready"); await expect(row).toContainText("Ready");
  expect((await listConnections(fx.db, "alice")).map(c => c.peer)).toEqual([account]);
  expect(fx.posts.social.some(w => w.kind === "follow")).toBe(false);
});

test("reporting defaults to no message sharing and stores excerpts only with explicit consent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const fx = await setup(page);
  const conn = await acceptConnection(fx.db, account, (await requestConnection(fx.db, "alice", account, "Initial intro note")).id);
  await sendMessage(fx.db, "alice", conn.id, "Unsolicited spam link", crypto.randomUUID());
  const [{ id: messageId }] = (await getConversation(fx.db, account, conn.id)).messages;
  await page.goto(url + "&tab=inbox");
  await page.locator(".find-mail").filter({ hasText: "@alice" }).click();
  const chat = page.getByRole("dialog", { name: "Chat with @alice" });
  await expect(chat.getByRole("log")).toContainText("Unsolicited spam link");
  const openReport = () => chat.getByRole("button", { name: "Report message from @alice" }).click();
  const report = page.getByRole("dialog", { name: "Report @alice" }), consent = report.getByRole("checkbox", { name: "Include selected message" });
  await openReport();
  await expect(consent).not.toBeChecked(); await expect(report.locator(".connection-report-preview")).toHaveCount(0); expect(fx.posts.report).toEqual([]);
  await report.getByRole("button", { name: "Scam", exact: true }).click();
  await report.getByRole("button", { name: "Report", exact: true }).click();
  await expect(report.getByRole("status")).toHaveText("Report saved");
  await report.getByRole("button", { name: "Done", exact: true }).click();
  await openReport();
  await expect(consent).not.toBeChecked();
  await report.getByRole("button", { name: "Harassment", exact: true }).click();
  await consent.check(); await expect(report.locator(".connection-report-preview")).toContainText("Unsolicited spam link");
  await report.getByLabel("Details").fill("Repeated spam");
  await report.getByRole("button", { name: "Report", exact: true }).click();
  await expect(report.getByRole("status")).toHaveText("Report saved");
  const rows = fx.sql.prepare("SELECT reason, details, message_id, message_kind, message_excerpt FROM connection_reports WHERE connection_id = ?").all(conn.id) as Record<string, unknown>[];
  expect(rows).toHaveLength(2);
  expect(rows.find(r => r.reason === "scam")).toMatchObject({ message_id: null, message_kind: null, message_excerpt: null });
  expect(rows.find(r => r.reason === "harassment")).toMatchObject({ details: "Repeated spam", message_id: messageId, message_kind: "message", message_excerpt: "Unsolicited spam link" });
  expect(fx.posts.report[0]).toMatchObject({ includeMessage: false }); expect(fx.posts.report[0]).not.toHaveProperty("messageId");
  expect(fx.posts.report[1]).toMatchObject({ includeMessage: true, messageId });
  expect((await listConnections(fx.db, account))[0].state).toBe("connected");
  expect(fx.posts.social.some(w => w.kind === "follow")).toBe(false);
});
