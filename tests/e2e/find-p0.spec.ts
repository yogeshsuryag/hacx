import { test, expect, type Page, type Route } from "@playwright/test";
import { sqliteD1 } from "../sqlite-d1";
import { readFind, writeFind } from "../../lib/find-store";
import {
  SIGNAL_INTENTIONS,
  readFindSignals,
  writeFindSignal,
  type SignalIntention,
} from "../../lib/find-signals";
import { readDailyMatches } from "../../lib/daily-matches-store";
import { FindError, type FindProfile } from "../../lib/find";
import { getConversation, listConnections, requestConnection } from "../../lib/connections";

const FIND_URL = "/feed?view=find";
const ACCOUNT = "fixture";

type SeedOptions = Partial<Omit<FindProfile, "username" | "updated">>;
type SocialWrite = Record<string, unknown>;
type SignalWrite = Record<string, unknown>;

async function fulfillFindError(route: Route, error: unknown) {
  if (error instanceof FindError) {
    return route.fulfill({ status: error.status, json: { error: error.message } });
  }
  throw error;
}

async function setupFindP0(page: Page) {
  await page.context().addCookies([
    { name: "hacx_e2e_session", value: ACCOUNT, url: "http://127.0.0.1" },
  ]);

  const { db, sql } = sqliteD1();
  const savedPeople = new Set<string>();
  const socialWrites: SocialWrite[] = [];
  const signalWrites: SignalWrite[] = [];
  const reportCalls: string[] = [];

  const publish = async (owner: string, overrides: SeedOptions = {}) => {
    const result = await writeFind(db, owner, {
      action: "publish",
      owner,
      profile: {
        role: "Founder",
        headline: "Tools for engineers",
        lookingFor: "Design partners",
        topics: ["AI"],
        stages: ["Seed"],
        ...overrides,
      },
    });
    return result.profile!;
  };

  // Seed signed-in opt-in listed user.
  await publish(ACCOUNT, {
    role: "Builder",
    headline: "Shipping local-first developer tools",
    lookingFor: "Founders and early testers",
    topics: ["AI", "Developer tools"],
    stages: ["Seed"],
  });

  // Exact pathname mocks prevent subroutes from being shadowed by /api/find or /api/connections.
  await page.route(
    (url) => url.pathname === "/api/account",
    async (route) => {
      const req = route.request();
      const params = new URL(req.url()).searchParams;
      if (req.method() === "GET" && !params.has("item")) {
        return route.fulfill({
          json: { user: { id: ACCOUNT } },
          headers: { "Cache-Control": "no-store" },
        });
      }
      return route.fulfill({ status: 401, json: { error: "Unmocked account action." } });
    },
  );

  await page.route(
    (url) => url.pathname === "/api/social",
    async (route) => {
      const req = route.request();
      if (req.method() === "GET") {
        const params = new URL(req.url()).searchParams;
        if (params.has("profile") || params.has("authors")) {
          return route.fulfill({ json: { posts: [], more: false } });
        }
        return route.fulfill({
          json: {
            saved: [...savedPeople].map((target) => ({
              kind: "person",
              target,
              data: {},
              created: Date.now(),
            })),
            preferences: {},
            posts: [],
          },
          headers: { "Cache-Control": "no-store" },
        });
      }
      const body = req.postDataJSON() as SocialWrite;
      socialWrites.push(body);
      if (body.kind === "person" && typeof body.target === "string") {
        if (body.remove) savedPeople.delete(body.target);
        else savedPeople.add(body.target);
      }
      return route.fulfill({ json: { ok: true } });
    },
  );

  await page.route(
    (url) => url.pathname === "/api/find",
    async (route) => {
      const req = route.request();
      try {
        if (req.method() === "POST") {
          const json = await writeFind(db, ACCOUNT, req.postDataJSON());
          return route.fulfill({ json, headers: { "Cache-Control": "no-store" } });
        }
        const params = new URL(req.url()).searchParams;
        const result = await readFind(db, params);
        const signalFilter = params.get("signal")?.trim().toLowerCase() ?? "";
        if (signalFilter && "profiles" in result) {
          const now = Date.now();
          const profiles = result.profiles.filter((profile) => {
            const signal = profile.signal;
            if (!signal || signal.expiresAt <= now) return false;
            if (signalFilter === "active" || signalFilter === "any") return true;
            return (
              SIGNAL_INTENTIONS.includes(signalFilter as SignalIntention) &&
              signal.intentions.some((item) => item.toLowerCase() === signalFilter)
            );
          });
          return route.fulfill({
            json: { ...result, profiles },
            headers: { "Cache-Control": "no-store" },
          });
        }
        return route.fulfill({ json: result, headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        return fulfillFindError(route, error);
      }
    },
  );

  await page.route(
    (url) => url.pathname === "/api/find/signals",
    async (route) => {
      const req = route.request();
      try {
        if (req.method() === "POST") {
          const body = req.postDataJSON() as SignalWrite;
          signalWrites.push(body);
          const json = await writeFindSignal(db, ACCOUNT, body);
          return route.fulfill({ json, headers: { "Cache-Control": "no-store" } });
        }
        const json = await readFindSignals(db, new URL(req.url()).searchParams);
        return route.fulfill({ json, headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        return fulfillFindError(route, error);
      }
    },
  );

  await page.route(
    (url) => url.pathname === "/api/find/matches",
    async (route) => {
      const owner = new URL(route.request().url()).searchParams.get("owner");
      if (owner !== ACCOUNT) {
        return route.fulfill({ status: 401, json: { error: "Account mismatch." } });
      }
      const matches = await readDailyMatches(db, ACCOUNT);
      return route.fulfill({
        json: { matches },
        headers: { "Cache-Control": "private, no-store" },
      });
    },
  );

  await page.route(
    (url) => url.pathname === "/api/find/interest",
    async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (route.request().method() === "GET") {
        if (params.get("owner") !== ACCOUNT) {
          return route.fulfill({ status: 401, json: { error: "Account mismatch." } });
        }
        if (params.has("peer")) {
          return route.fulfill({
            json: { peer: params.get("peer"), interested: false, mutual: false },
            headers: { "Cache-Control": "private, no-store" },
          });
        }
        return route.fulfill({
          json: { interests: [] },
          headers: { "Cache-Control": "private, no-store" },
        });
      }
      return route.fulfill({ status: 405, json: { error: "Handled by find-safety.spec.ts." } });
    },
  );

  await page.route(
    (url) => url.pathname === "/api/connections",
    async (route) => {
      const req = route.request();
      const params = new URL(req.url()).searchParams;
      if (req.method() === "GET") {
        if (params.get("owner") !== ACCOUNT) {
          return route.fulfill({ status: 401, json: { error: "Account mismatch." } });
        }
        const id = params.get("id");
        const json = id
          ? await getConversation(db, ACCOUNT, id)
          : { connections: await listConnections(db, ACCOUNT) };
        return route.fulfill({ json, headers: { "Cache-Control": "private, no-store" } });
      }
      const { owner, action, peer, text, requestId } = req.postDataJSON();
      if (owner !== ACCOUNT) {
        return route.fulfill({ status: 401, json: { error: "Account mismatch." } });
      }
      if (action === "request") {
        const connection = await requestConnection(db, owner, peer, text, requestId);
        return route.fulfill({ json: { connection } });
      }
      return route.fulfill({ json: { connection: null } });
    },
  );

  await page.route(
    (url) => url.pathname === "/api/connections/report",
    async (route) => {
      reportCalls.push(route.request().url());
      return route.fulfill({ status: 405, json: { error: "Handled by find-safety.spec.ts." } });
    },
  );

  return {
    db,
    sql,
    publish,
    socialWrites,
    signalWrites,
    reportCalls,
    close: () => sql.close(),
  };
}

test("own expiring signal can be set, updated and cleared in People tab while peer signals stay read-only and filterable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  const fx = await setupFindP0(page);
  try {
    await fx.publish("alice", {
      role: "Founder",
      headline: "Realtime observability for AI agents",
      lookingFor: "Systems engineers",
      topics: ["AI"],
      stages: ["Seed"],
    });
    await fx.publish("bob", {
      role: "Investor",
      headline: "Backing climate and health teams",
      lookingFor: "Pre-seed founders",
      topics: ["Health"],
      stages: ["Seed"],
    });
    await writeFindSignal(fx.db, "alice", {
      action: "set",
      owner: "alice",
      signal: {
        intentions: ["hiring", "design partners"],
        openHours: "Tue–Thu 10–12 UTC",
        ttlDays: 7,
      },
    });
    // Insert an expired signal directly to confirm expired rows are never surfaced.
    fx.sql
      .prepare(
        "INSERT INTO find_signals (username, intentions, open_hours, expires_at, updated) VALUES (?, ?, ?, ?, ?)",
      )
      .run("bob", JSON.stringify(["raising"]), "Mon 12 UTC", Date.now() - 60_000, Date.now() - 120_000);

    await page.goto(FIND_URL);

    // Five primary mobile destinations preserved with Find last.
    const nav = page.locator(".mobile-nav");
    await expect(nav.getByRole("button")).toHaveCount(5);
    await expect(nav.getByRole("button").last()).toHaveAttribute("aria-label", "Find");

    const rows = page.locator(".find-rows");
    const aliceCard = rows.locator('article.find-person[aria-label="@alice"]');
    const bobCard = rows.locator('article.find-person[aria-label="@bob"]');
    const ownCard = page.locator(".find-availability");

    await expect(rows.locator("article.find-person")).toHaveCount(3);

    // Peer active signal renders read-only without an edit trigger.
    const aliceSignal = aliceCard.getByLabel("Signals for @alice");
    await expect(aliceSignal).toBeVisible();
    await expect(aliceSignal).toContainText("Hiring");
    await expect(aliceSignal).toContainText("Design partners");
    await expect(aliceSignal).toContainText("Tue–Thu 10–12 UTC");
    await expect(aliceSignal).toContainText(/\d+[hd] left/);
    await expect(aliceCard.locator(".find-signals-trigger")).toHaveCount(0);

    // Expired peer signal stays hidden.
    await expect(bobCard.locator(".find-signals")).toHaveCount(0);

    // Set own expiring signal.
    const setTrigger = ownCard.getByRole("button", { name: "Set signal" });
    await expect(setTrigger).toBeVisible();
    expect((await setTrigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await setTrigger.click();

    const dialog = page.locator("dialog.find-signals-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Raising", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Raising", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await dialog.getByLabel("Open hours").fill("Mon 9–11 UTC");
    await dialog.getByRole("button", { name: "7d", exact: true }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const ownSignal = ownCard.getByLabel(`Signals for @${ACCOUNT}`);
    await expect(ownSignal).toContainText("Raising");
    await expect(ownSignal).toContainText("Mon 9–11 UTC");
    await expect(ownSignal).toContainText(/\d+[hd] left/);
    expect(fx.signalWrites).toHaveLength(1);
    expect(fx.signalWrites[0].action).toBe("set");

    // Update own expiring signal.
    await ownCard.getByRole("button", { name: `Edit signal for @${ACCOUNT}` }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Raising", exact: true }).click();
    await dialog.getByRole("button", { name: "Co-founder", exact: true }).click();
    await dialog.getByLabel("Open hours").fill("Fri 14–16 UTC");
    await dialog.getByRole("button", { name: "14d", exact: true }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await expect(ownSignal).toContainText("Co-founder");
    await expect(ownSignal).toContainText("Fri 14–16 UTC");
    await expect(ownSignal).toContainText(/\d+[hd] left/);
    await expect(ownSignal).not.toContainText("Raising");
    await expect(ownSignal).not.toContainText("Mon 9–11 UTC");

    // Filter People using 'Filter people' then select aria-label 'Signal'.
    await page.getByRole("button", { name: "Filter people" }).click();
    const signalSelect = page.locator('.find-refine select[aria-label="Signal"]');
    await expect(signalSelect).toBeVisible();
    await signalSelect.selectOption({ label: "Hiring" });
    await expect(rows.locator("article.find-person")).toHaveCount(1);
    await expect(aliceCard).toBeVisible();

    await signalSelect.selectOption("");
    await expect(rows.locator("article.find-person")).toHaveCount(3);

    // Clear own signal without affecting peer signals.
    await ownCard.getByRole("button", { name: `Edit signal for @${ACCOUNT}` }).click();
    await dialog.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(ownCard.locator(".find-signals-row")).toHaveCount(0);
    await expect(ownCard.getByRole("button", { name: "Set signal" })).toBeVisible();
    await expect(aliceSignal).toBeVisible();
    expect(fx.signalWrites.at(-1)).toMatchObject({ action: "clear", owner: ACCOUNT });

    expect(fx.socialWrites.some((entry) => entry.kind === "follow")).toBe(false);
    expect(fx.reportCalls).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  } finally {
    fx.close();
  }
});

test("optional Find links render safely on cards and can be added in the editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const fx = await setupFindP0(page);
  try {
    await fx.publish("alice", {
      role: "Founder",
      headline: "Fast static analysis for TypeScript",
      lookingFor: "Design partners",
      topics: ["Developer tools"],
      stages: ["Seed"],
      githubUrl: "https://github.com/alice/hacx",
      portfolioUrl: "https://www.alice.dev",
      productUrl: "https://ship.alice.dev",
      url: "https://alice.example",
    });

    await page.goto(FIND_URL);
    const rows = page.locator(".find-rows");
    const aliceCard = rows.locator('article.find-person[aria-label="@alice"]');
    const ownCard = rows.locator(`article.find-person[aria-label="@${ACCOUNT}"]`);

    const expectedLinks = [
      { kind: "github", href: "https://github.com/alice/hacx", label: "GitHub: alice/hacx", text: "alice/hacx" },
      { kind: "portfolio", href: "https://www.alice.dev/", label: "Portfolio: alice.dev", text: "alice.dev" },
      { kind: "product", href: "https://ship.alice.dev/", label: "Shipped product: ship.alice.dev", text: "ship.alice.dev" },
      { kind: "website", href: "https://alice.example/", label: "Website: alice.example", text: "alice.example" },
    ];
    for (const item of expectedLinks) {
      const link = aliceCard.locator(`.find-links a[data-find-link="${item.kind}"]`);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", item.href);
      await expect(link).toHaveAttribute("aria-label", item.label);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);
      await expect(link).toHaveAttribute("rel", /noreferrer/);
      await expect(link).toHaveAttribute("rel", /nofollow/);
      await expect(link).toHaveAttribute("rel", /ugc/);
      await expect(link).toContainText(item.text);
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    // Add optional links on own opt-in listing via FindEditor.
    await ownCard.getByRole("button", { name: `Edit @${ACCOUNT}` }).click();
    const editor = page.locator("dialog.find-editor");
    await expect(editor).toBeVisible();
    await editor.getByRole("button", { name: "Add GitHub link" }).click();
    await editor.getByLabel("GitHub", { exact: true }).fill("https://github.com/fixture/hacx-tool");
    await editor.getByRole("button", { name: "Add Portfolio link" }).click();
    const portfolioInput = editor.getByLabel("Portfolio", { exact: true });
    await portfolioInput.fill("https://fixture.dev");
    await editor.getByRole("button", { name: "Clear Portfolio" }).click();
    await expect(portfolioInput).toHaveValue("");
    await portfolioInput.fill("https://fixture.dev");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toHaveCount(0);

    await expect(ownCard.locator('.find-links a[data-find-link="github"]')).toHaveAttribute(
      "href",
      "https://github.com/fixture/hacx-tool",
    );
    await expect(ownCard.locator('.find-links a[data-find-link="portfolio"]')).toHaveAttribute(
      "href",
      "https://fixture.dev/",
    );
    expect(fx.socialWrites.some((entry) => entry.kind === "follow")).toBe(false);
    expect(fx.reportCalls).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  } finally {
    fx.close();
  }
});

test("daily matches surface shared overlap reasons, respect exclusions and open connect without auto-follow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ colorScheme: "dark" });
  const fx = await setupFindP0(page);
  try {
    await fx.publish("alice", {
      role: "Founder",
      headline: "Building eval pipelines for LLM teams",
      lookingFor: "Tooling collaborators",
      topics: ["AI"],
      stages: ["Seed"],
    });
    await fx.publish("bob", {
      role: "Investor",
      headline: "Backing devtool founders at seed",
      lookingFor: "Developer tool builders",
      topics: ["Developer tools"],
      stages: ["Seed"],
    });
    await fx.publish("carol", {
      role: "Founder",
      headline: "Clinical scheduling software",
      lookingFor: "Health systems",
      topics: ["Health"],
      stages: ["Growth"],
    });
    await fx.publish("dave", {
      role: "Founder",
      headline: "Already connected AI founder",
      lookingFor: "Partners",
      topics: ["AI"],
      stages: ["Seed"],
    });
    await requestConnection(fx.db, "dave", ACCOUNT, "Already in touch.");

    await page.goto(FIND_URL);
    const today = page.getByRole("region", { name: "Today" });
    await expect(today).toBeVisible();
    await expect(today.locator("article.daily-match")).toHaveCount(2);

    const aliceMatch = today.locator('article.daily-match[aria-label="@alice"]');
    const bobMatch = today.locator('article.daily-match[aria-label="@bob"]');
    await expect(aliceMatch).toContainText("Shared AI · Seed");
    await expect(bobMatch).toContainText("Shared Developer tools · Seed");
    await expect(today.locator(`article.daily-match[aria-label="@${ACCOUNT}"]`)).toHaveCount(0);
    await expect(today.locator('article.daily-match[aria-label="@carol"]')).toHaveCount(0);
    await expect(today.locator('article.daily-match[aria-label="@dave"]')).toHaveCount(0);

    const connectAlice = aliceMatch.getByRole("button", { name: "Connect with @alice" });
    expect((await connectAlice.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await connectAlice.click();

    const dialog = page.locator("dialog.connection-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Tooling collaborators");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    expect(fx.socialWrites.some((entry) => entry.kind === "follow")).toBe(false);
    expect(await listConnections(fx.db, "alice")).toEqual([]);
    expect(fx.reportCalls).toEqual([]);
  } finally {
    fx.close();
  }
});
