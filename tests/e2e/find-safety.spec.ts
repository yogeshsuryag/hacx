import { test, expect, type Page, type Route } from "@playwright/test";
import { sqliteD1 } from "../sqlite-d1";
import { readFind, writeFind } from "../../lib/find-store";
import {
  acceptConnection,
  endConnection,
  getConversation,
  listConnections,
  readConnection,
  requestConnection,
  sendMessage,
} from "../../lib/connections";

const url = "/feed?view=find";
const account = "fixture";
const signIn = (page: Page) =>
  page.context().addCookies([{ name: "hacx_e2e_session", value: account, url: "http://127.0.0.1" }]);

type SetupOptions = {
  interceptConnection?: (route: Route, body: Record<string, unknown>) => Promise<boolean>;
  onConnectionsRequest?: (route: Route) => Promise<boolean>;
};

// Disposable local SQLite directory with mocked API routes; never hits HN or real accounts.
async function setup(page: Page, options: SetupOptions = {}) {
  await signIn(page);
  const { db } = sqliteD1();
  const publish = async (owner: string, role: string, topic = "AI") => writeFind(db, owner, {
    action: "publish",
    owner,
    profile: { role, headline: "Tools for engineers", lookingFor: "Design partners", topics: [topic], stages: ["Seed"] },
  });
  await publish(account, "Builder");
  await publish("alice", "Founder");
  await publish("bob", "Investor", "Health");

  await page.route("**/api/find**", async route => {
    const req = route.request();
    const json = req.method() === "POST"
      ? await writeFind(db, account, req.postDataJSON())
      : await readFind(db, new URL(req.url()).searchParams);
    await route.fulfill({ json });
  });

  await page.route("**/api/connections**", async route => {
    const req = route.request();
    if (options.onConnectionsRequest && await options.onConnectionsRequest(route)) return;
    const params = new URL(req.url()).searchParams;
    if (req.method() === "GET") {
      const id = params.get("id");
      const json = id ? await getConversation(db, account, id) : { connections: await listConnections(db, account) };
      return route.fulfill({ json });
    }
    const body = req.postDataJSON() as Record<string, unknown>;
    if (options.interceptConnection && await options.interceptConnection(route, body)) return;
    const { owner, action, id, peer, text, through, requestId } = body as {
      owner: string;
      action: string;
      id: string;
      peer: string;
      text: string;
      through: number;
      requestId?: string;
    };
    expect(owner).toBe(account);
    const connection = action === "request" ? await requestConnection(db, owner, peer, text, requestId)
      : action === "accept" ? await acceptConnection(db, owner, id)
      : action === "read" ? await readConnection(db, owner, id, through)
      : action === "send" ? await sendMessage(db, owner, id, text, requestId ?? "")
      : await endConnection(db, owner, id, action as "decline" | "withdraw" | "disconnect" | "block") ?? null;
    await route.fulfill({ json: { connection } });
  });

  return { db, publish };
}

test("failed message send retries with the same request ID without losing text", async ({ page }) => {
  const attempts: Array<{ requestId: unknown; text: unknown }> = [];
  let failNext = true;
  const { db } = await setup(page, {
    interceptConnection: async (route, body) => {
      if (body.action !== "send") return false;
      attempts.push({ requestId: body.requestId, text: body.text });
      if (failNext) {
        failNext = false;
        await route.fulfill({ status: 503, json: { error: "Message failed to send." } });
        return true;
      }
      return false;
    },
  });
  const intro = await requestConnection(db, "alice", account, "Can we compare notes on deployment?");
  await acceptConnection(db, account, intro.id);

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(url + "&tab=inbox");
  await page.locator(".find-mail").filter({ hasText: "@alice" }).click();

  const dialog = page.getByRole("dialog", { name: "Chat with @alice" });
  const log = dialog.getByRole("log", { name: "Chat with @alice" });
  await expect(log).toContainText("Can we compare notes on deployment?");

  const text = "Happy to share the checklist today.";
  await dialog.getByRole("textbox", { name: "Message @alice" }).fill(text);
  await dialog.getByRole("button", { name: "Send message" }).click();

  await expect(dialog.getByRole("alert")).toContainText("Message failed to send.");
  await expect(log).toContainText(text);

  await dialog.getByRole("button", { name: "Retry" }).click();

  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(log.getByText(text, { exact: true })).toHaveCount(1);
  expect(attempts).toHaveLength(2);
  expect(typeof attempts[0].requestId).toBe("string");
  expect(attempts[0].requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  expect(attempts[1].requestId).toBe(attempts[0].requestId);
  expect(attempts[1].text).toBe(text);
  await expect.poll(async () => (await getConversation(db, "alice", intro.id)).messages.map(m => m.text)).toEqual([text]);
});

test("incoming requests can be declined or blocked and prevent immediate re-requests", async ({ page }) => {
  const { db } = await setup(page);
  await requestConnection(db, "alice", account, "Can I pitch our devtool?");
  await requestConnection(db, "bob", account, "Open to an angel chat?");

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(url + "&tab=inbox");

  await page.locator(".find-mail").filter({ hasText: "@alice" }).click();
  const aliceDialog = page.getByRole("dialog", { name: "Intro from @alice" });
  await expect(aliceDialog).toContainText("Can I pitch our devtool?");
  await aliceDialog.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(aliceDialog).toHaveCount(0);
  await expect(page.locator(".find-mail").filter({ hasText: "@alice" })).toHaveCount(0);

  await page.locator(".find-mail").filter({ hasText: "@bob" }).click();
  const bobDialog = page.getByRole("dialog", { name: "Intro from @bob" });
  await expect(bobDialog).toContainText("Open to an angel chat?");
  await bobDialog.getByRole("button", { name: "Block", exact: true }).click();
  await expect(bobDialog.getByText("Block @bob?")).toBeVisible();
  await bobDialog.getByRole("button", { name: "Block", exact: true }).click();
  await expect(bobDialog).toHaveCount(0);
  await expect(page.getByText("No introductions yet")).toBeVisible();

  expect(await listConnections(db, account)).toEqual([]);
  await expect(requestConnection(db, "alice", account, "Trying again after decline")).rejects.toThrow("Unable to send this introduction.");
  await expect(requestConnection(db, "bob", account, "Trying again after block")).rejects.toThrow("Unable to send this introduction.");
});

test("signing out clears private inbox, saved profiles, and Find profile state", async ({ page }) => {
  let signedOut = false;
  let connectionsAfterSignOut = 0;
  const { db } = await setup(page, {
    onConnectionsRequest: async route => {
      if (!signedOut) return false;
      connectionsAfterSignOut++;
      await route.fulfill({ status: 401, json: { error: "Sign in again to see your inbox." } });
      return true;
    },
  });
  await page.route("**/api/account**", async route => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON() as { action?: string; owner?: string } | null;
      if (body?.action === "logout") {
        expect(body.owner).toBe(account);
        signedOut = true;
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ status: 401, json: { error: "Unsupported in fixture." } });
    }
    return route.fulfill({ json: { user: signedOut ? null : { id: account } } });
  });
  await page.route("**/api/social**", async route => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).searchParams.get("owner") === account) {
      if (signedOut) return route.fulfill({ status: 401, json: { error: "Sign in to sync your Hacx library." } });
      return route.fulfill({
        json: {
          saved: [{ kind: "person", target: "alice", data: {}, created: 1 }],
          preferences: {},
          posts: [],
        },
      });
    }
    if (req.method() === "POST") {
      return route.fulfill(signedOut ? { status: 401, json: { error: "Unauthorized" } } : { json: { ok: true } });
    }
    return route.continue();
  });

  await requestConnection(db, "alice", account, "Private intro text before logout");

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(url + "&tab=inbox");
  await expect(page.locator(".find-mail").filter({ hasText: "Private intro text before logout" })).toBeVisible();

  await page.getByRole("tab", { name: "Saved" }).click();
  await expect(page).toHaveURL(/tab=saved/);
  await expect(page.getByRole("tabpanel", { name: "Saved" })).toContainText("@alice");

  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByRole("button", { name: "Edit profile" })).toBeVisible();

  await page.getByRole("button", { name: "Account menu for fixture" }).click();
  await page.getByRole("menuitem", { name: "Sign out @fixture" }).click();
  await expect(page.locator('.account-button[aria-label="Sign in with Hacker News"]')).toBeVisible();
  connectionsAfterSignOut = 0;

  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Find" }).click();
  await expect(page.locator(".find-head").getByRole("button", { name: "Join Find" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit profile" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Inbox" }).click();
  const inboxPanel = page.getByRole("tabpanel", { name: "Inbox" });
  await expect(inboxPanel.getByText("Your introductions")).toBeVisible();
  await expect(inboxPanel.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.locator(".find-mail")).toHaveCount(0);
  await expect(page.getByText("Private intro text before logout")).toHaveCount(0);

  await page.getByRole("tab", { name: "Saved" }).click();
  await expect(page).toHaveURL(/tab=saved/);
  const savedPanel = page.getByRole("tabpanel", { name: "Saved" });
  await expect(savedPanel.getByText("Save people to meet later")).toBeVisible();
  await expect(savedPanel.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(savedPanel).not.toContainText("@alice");

  expect(connectionsAfterSignOut).toBe(0);
});

test("Escape dismisses options menu, block confirmation, and chat dialog in order", async ({ page }) => {
  const { db } = await setup(page);
  const intro = await requestConnection(db, "alice", account, "Quick question about your launch");
  await acceptConnection(db, account, intro.id);

  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto(url + "&tab=inbox");
  await page.locator(".find-mail").filter({ hasText: "@alice" }).click();

  const dialog = page.getByRole("dialog", { name: "Chat with @alice" });
  await expect(dialog.getByRole("log", { name: "Chat with @alice" })).toContainText("Quick question about your launch");

  const options = dialog.getByRole("button", { name: "Conversation options" });
  await options.click();
  await expect(dialog.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("menu")).toHaveCount(0);
  await expect(options).toBeFocused();
  await expect(dialog).toBeVisible();

  await options.click();
  await dialog.getByRole("menuitem", { name: "Block @alice" }).click();
  await expect(dialog.getByText("Block @alice?")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog.getByText("Block @alice?")).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Message @alice" })).toBeFocused();
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
