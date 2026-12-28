import { test, expect, type Page } from "@playwright/test";
import { sqliteD1 } from "../sqlite-d1";
import { readFind, writeFind } from "../../lib/find-store";
import { listConnections, getConversation, requestConnection, acceptConnection, sendMessage, readConnection, endConnection } from "../../lib/connections";

const url = "/feed?view=find";
const account = "fixture";
const signIn = (page: Page) => page.context().addCookies([{ name: "hacx_e2e_session", value: account, url: "http://127.0.0.1" }]);

// Use real queries in a disposable database. Never send tests to a member or to HN.
async function directory(page: Page) {
  await signIn(page);
  const { db } = sqliteD1();
  const publish = async (owner: string, role: string, topic = "AI") => writeFind(db, owner, {
    action: "publish", owner,
    profile: { role, headline: "Tools for engineers", lookingFor: "Design partners", topics: [topic], stages: ["Seed"] },
  });
  await publish("alice", "Founder");
  await publish("bob", "Investor", "Health");
  await page.route(url => url.pathname === "/api/find", async route => {
    const req = route.request();
    const json = req.method() === "POST" ? await writeFind(db, account, req.postDataJSON()) : await readFind(db, new URL(req.url()).searchParams);
    await route.fulfill({ json });
  });
  await page.route(url => url.pathname === "/api/connections", async route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    if (req.method() === "GET") {
      const id = params.get("id");
      const json = id ? await getConversation(db, account, id) : { connections: await listConnections(db, account) };
      return route.fulfill({ json });
    }
    const { owner, action, id, peer, text, through, requestId } = req.postDataJSON();
    expect(owner).toBe(account);
    const connection = action === "request" ? await requestConnection(db, owner, peer, text, requestId)
      : action === "accept" ? await acceptConnection(db, owner, id)
      : action === "read" ? await readConnection(db, owner, id, through)
      : action === "send" ? await sendMessage(db, owner, id, text, requestId)
      : await endConnection(db, owner, id, action) ?? null;
    await route.fulfill({ json: { connection } });
  });
  return { db, publish };
}

test("private APIs reject guessed owners, guests and cross-origin mutations", async ({ page, baseURL }) => {
  const endpoint = "/api/connections?owner=fixture";
  const response = await page.request.get(endpoint);
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await signIn(page);
  expect((await page.request.get("/api/connections?owner=someone")).status()).toBe(401);
  for (const path of ["/api/connections", "/api/find"]) {
    const data = { owner: "someone", action: "remove" };
    for (const origin of ["https://elsewhere.example", new URL(baseURL!).origin]) {
      const result = await page.request.post(path, { data, headers: { origin } });
      expect(result.status()).toBe(origin.includes("elsewhere") ? 403 : 401);
    }
  }
});

test("five mobile tabs, matching, shared links, saving and a reversible introduction", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const { publish, db } = await directory(page);
  await publish(account, "Builder");
  await page.route("**/api/social", async route => {
    if (route.request().method() === "POST") await route.fulfill({ json: { ok: true } });
    else await route.continue();
  });
  await page.goto(url);
  const nav = page.locator(".mobile-nav");
  await expect(nav.getByRole("button")).toHaveCount(5);
  await expect(nav.getByRole("button").last()).toHaveAttribute("aria-label", "Find");
  await expect(page.locator(".find-person")).toHaveCount(3);
  for (const box of await nav.locator("button").evaluateAll(btns => btns.map(btn => btn.getBoundingClientRect().width))) expect(box).toBeGreaterThanOrEqual(44);
  await page.getByLabel("Filter people").click();
  await page.getByRole("button", { name: "Shared topics and stage" }).click();
  await expect(page.locator(".find-person")).toHaveCount(1);
  await expect(page.getByLabel("Connect with @alice")).toBeVisible();
  await page.getByLabel("Save @alice", { exact: true }).click();
  await page.getByRole("tab", { name: "Saved" }).click();
  await expect(page).toHaveURL(/tab=saved/);
  const panel = page.getByRole("tabpanel", { name: "Saved" });
  await panel.getByLabel("Connect with @alice").click();
  const dialog = page.locator("dialog.connection-dialog");
  await expect(dialog).toContainText("Design partners");
  await dialog.locator("textarea").fill("Can we try this on our team?");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await panel.getByLabel("Connect with @alice").click();
  await expect(dialog.locator("textarea")).toHaveValue("Can we try this on our team?");
  await dialog.getByRole("button", { name: "Send intro" }).click();
  await expect(dialog.getByText("Pending", { exact: true })).toBeVisible();
  expect((await listConnections(db, "alice"))[0].state).toBe("received");
  await dialog.getByRole("button", { name: "Withdraw" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await listConnections(db, "alice")).toEqual([]);
  await page.goto(url + "&q=%40bob");
  await expect(page.getByLabel("Connect with @bob")).toBeVisible();
  await expect(page.locator(".find-person")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test("publish an opt-in card and remove it without losing the inbox", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await directory(page);
  await page.goto(url);
  const button = page.locator("#find-mobile-tools button");
  await expect(page.locator(".find-person")).toHaveCount(2);
  await button.click();
  const editor = page.locator("dialog.find-editor");
  await editor.getByRole("button", { name: "Founder", exact: true }).click();
  await editor.getByLabel("What are you building?").fill("A co-pilot for shipping hardware");
  await editor.getByLabel("Looking for").fill("Industrial designers");
  await editor.getByRole("button", { name: "Hardware", exact: true }).click();
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("A co-pilot for shipping hardware")).toBeVisible();
  await button.click();
  await editor.getByRole("button", { name: "Remove", exact: true }).click();
  await editor.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".find-person")).toHaveCount(2);
  await page.getByRole("tab", { name: "Inbox" }).click();
  await expect(page.getByText("No introductions yet")).toBeVisible();
});

test("private recipient accepts, replies and disconnects; no story is involved", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const { db, publish } = await directory(page);
  await publish(account, "Investor");
  const pending = await requestConnection(db, "alice", account, "Can we talk about seed funding?");
  await page.goto(url + "&tab=inbox");
  await page.locator(".find-mail").click();
  const dialog = page.locator("dialog.connection-dialog");
  await expect(dialog).toContainText("Can we talk about seed funding?");
  await dialog.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(dialog.getByRole("log")).toContainText(pending.intro);
  await dialog.getByLabel("Message @alice").fill("Yes, send a short demo.");
  await dialog.getByLabel("Send message").click();
  await expect.poll(async () => (await getConversation(db, "alice", pending.id)).messages.length).toBe(1);
  await sendMessage(db, "alice", pending.id, "Great, thanks!", crypto.randomUUID());
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(dialog.getByRole("log")).toContainText("Great, thanks!", { timeout: 8500 });
  await dialog.getByLabel("Conversation options").click();
  await dialog.getByRole("menuitem", { name: "Disconnect" }).click();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await listConnections(db, "alice")).toEqual([]);
});
