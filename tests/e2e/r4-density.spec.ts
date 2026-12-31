import { test, expect } from "@playwright/test";

async function openApp(page: import("@playwright/test").Page) {
  const account = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/account",
  );
  await page.goto("/feed");
  await account;
}

// Delay only the next-page request so the feed loader is on screen long enough
// to sample its animation in a real browser.
async function throttleNextPage(page: import("@playwright/test").Page, ms = 2500) {
  await page.route(
    (url) =>
      url.pathname === "/api/hn" && url.searchParams.get("page") === "1",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue();
    },
  );
}

const ORB_IMAGE =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="24"><rect width="40" height="24" fill="#e33"/></svg>',
  );

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
});

test("spacing tokens and feed cells use consistent spacing at 412x915", async ({ page }) => {
  await openApp(page);
  const first = page.locator(".story:not(.story-detail)").first();
  await expect(first).toBeVisible({ timeout: 15000 });

  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(
      ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6"].map((key) => [
        key,
        style.getPropertyValue(key).trim(),
      ]),
    );
  });
  expect(tokens).toEqual({
    "--s1": "4px", "--s2": "8px", "--s3": "12px",
    "--s4": "16px", "--s5": "20px", "--s6": "24px",
  });

  const cell = await first.evaluate((el) => {
    const style = getComputedStyle(el);
    return { padding: style.padding };
  });
  expect(cell.padding).toBe("12px 16px 8px");

  const avatar = first.locator(".story-side > .avatar");
  const box = await avatar.boundingBox();
  expect(box?.width).toBe(40);
  expect(box?.height).toBe(40);

  const boxes = await first.evaluate((el) => {
    const pick = (selector: string) => {
      const node = el.querySelector(selector);
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    };
    return [
      pick(".story-meta"),
      pick(".story-title"),
      pick(".x-card"),
      pick(".story-actions"),
    ];
  });
  const present = boxes.filter((b): b is { top: number; bottom: number } => !!b);
  expect(present.length).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < present.length; i++) {
    expect(present[i].top, "sibling text blocks must not overlap").toBeGreaterThanOrEqual(
      present[i - 1].bottom - 0.5,
    );
  }

  const perScreen = await page.evaluate(() => {
    const cells = [...document.querySelectorAll(".story:not(.story-detail)")];
    return cells.filter((cell) => {
      const rect = cell.getBoundingClientRect();
      return rect.top < window.innerHeight && rect.bottom > 96;
    }).length;
  });
  expect(perScreen).toBeGreaterThanOrEqual(4);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
});

test("non-compact feed links support domain-only, image, and text-only article cards", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hacx-preferences", JSON.stringify({ compact: false })));
  await openApp(page);
  const story = page.locator(".story:not(.story-detail)").filter({ has: page.locator(".x-card-compact.is-bare", { hasText: "example.test" }) }).first();
  const bare = story.locator(".x-card-compact.is-bare");
  await expect(bare).toBeVisible({ timeout: 15000 });
  await expect(bare).toContainText("example.test");
  await expect(story.locator(".reader-open, .story-domain")).toHaveCount(0);
  expect(await bare.evaluate(el => getComputedStyle(el).borderTopLeftRadius)).toBe("12px");

  let body: Record<string, string> = { kind: "link", image: ORB_IMAGE, title: "An app page", site: "example.test" };
  await page.route((url) => url.pathname === "/api/preview", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }),
  );
  await page.reload();
  const compact = page.locator(".story:not(.story-detail) .x-card-compact:not(.is-bare)").first();
  await expect(compact).toBeVisible({ timeout: 15000 });
  const thumb = (await compact.locator(".x-card-thumb").boundingBox())!;
  expect(Math.round(thumb.width)).toBe(Math.round(thumb.height));
  await expect(compact.locator(".x-card-title")).toHaveText("An app page");
  await expect(compact.locator(".x-card-site")).toHaveText("example.test");

  body = { kind: "article", image: ORB_IMAGE, title: "A long read", description: "Two lines of excerpt", site: "example.test" };
  await page.reload();
  const large = page.locator(".story:not(.story-detail) .x-card-large").first();
  await expect(large).toBeVisible({ timeout: 15000 });
  await expect(large.locator("img")).toHaveCount(0);
  await expect(large.locator(".x-card-excerpt")).toHaveText("Two lines of excerpt");
  const style = await large.evaluate(el => ({ radius: getComputedStyle(el).borderTopLeftRadius, marginTop: getComputedStyle(el).marginTop }));
  expect(style).toEqual({ radius: "16px", marginTop: "8px" });
});

test("action row has four X actions; repost lives in the overflow sheet", async ({ page }) => {
  await openApp(page);
  const first = page.locator(".story:not(.story-detail)").first();
  await expect(first).toBeVisible({ timeout: 15000 });
  const actions = first.locator(".story-actions button");
  await expect(actions).toHaveCount(4);
  const labels = await actions.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("aria-label")),
  );
  expect(labels.some((label) => /replies\. Open discussion/.test(label || ""))).toBe(true);
  expect(labels).toContain("Upvote");
  expect(labels).toContain("Bookmark post");
  expect(labels).toContain("Share post");
  expect(labels).not.toContain("Repost or quote");

  await first.getByRole("button", { name: "Post options" }).click();
  await expect(page.getByRole("menuitem", { name: "Repost or quote" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("feed reply icon aligns with the author without shrinking action targets", async ({ page }) => {
  await openApp(page);
  const first = page.locator('.home-feed-pane[data-pane="current"] .story:not(.story-detail)').first();
  await expect(first).toBeVisible({ timeout: 15000 });
  for (const width of [320, 412, 1280]) {
    await page.setViewportSize({ width, height: 915 });
    const author = (await first.locator(".story-meta .author").boundingBox())!;
    const reply = first.getByRole("button", { name: /replies\. Open discussion/ });
    const glyph = (await reply.locator("svg").boundingBox())!;
    expect(Math.abs(glyph.x - author.x)).toBeLessThanOrEqual(1);
    const actions = await first.locator(".story-actions button").all();
    const boxes = await Promise.all(actions.map(action => action.boundingBox()));
    for (const box of boxes) {
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]!.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width - 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("feed loader spinner runs forever with a unique keyframe while loading", async ({ page }) => {
  await throttleNextPage(page);
  await openApp(page);
  await expect(page.locator(".story:not(.story-detail)").first()).toBeVisible({ timeout: 15000 });

  await page.locator('.home-feed-pane[data-pane="current"] .feed-sentinel').scrollIntoViewIfNeeded();
  const spinner = page.locator('.home-feed-pane[data-pane="current"] .hacx-feed-spinner');
  await expect(spinner).toBeVisible({ timeout: 5000 });
  // Let the first style recalc start the CSS animation before sampling it.
  await page.waitForTimeout(120);

  const state = await spinner.evaluate((el) => {
    const computed = getComputedStyle(el);
    const animation = el.getAnimations()[0];
    return {
      name: computed.animationName,
      duration: computed.animationDuration,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      loading: el.parentElement?.getAttribute("data-loading"),
      playState: animation?.playState,
      iterations:
        animation?.effect?.getTiming().iterations === Infinity
          ? "Infinity"
          : String(animation?.effect?.getTiming().iterations),
      width: parseFloat(getComputedStyle(el).width),
      statusText: el.parentElement?.textContent?.trim() ?? "",
      rowHeight: el.parentElement?.getBoundingClientRect().height ?? 0,
    };
  });
  expect(state.reduced).toBe(false);
  expect(state.loading).toBe("true");
  expect(state.name).toBe("hacx-spin");
  expect(state.duration).toBe("0.75s");
  expect(state.playState).toBe("running");
  expect(state.iterations).toBe("Infinity");
  expect(state.width).toBe(24);
  expect(state.statusText).toBe("");
  expect(state.rowHeight).toBe(56);

  const transformChanged = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const el = document.querySelector('.home-feed-pane[data-pane="current"] .hacx-feed-spinner')!;
        const before = getComputedStyle(el).transform;
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve(getComputedStyle(el).transform !== before),
          ),
        );
      }),
  );
  expect(transformChanged).toBe(true);

  // One persistent loader: the animation's clock advances instead of resetting
  // when React re-renders during the load.
  const loader = page.locator('.home-feed-pane[data-pane="current"] .loading-inline.feed-spinner');
  await expect(loader).toHaveCount(1);
  const clockA = await spinner.evaluate(
    (el) => Number(el.getAnimations()[0]?.currentTime ?? 0),
  );
  await page.waitForTimeout(250);
  const clockB = await spinner.evaluate(
    (el) => Number(el.getAnimations()[0]?.currentTime ?? 0),
  );
  expect(clockB).toBeGreaterThan(clockA);
});

test("reduced motion keeps the functional spinner turning at 1.5s", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await throttleNextPage(page);
  await openApp(page);
  await expect(page.locator(".story:not(.story-detail)").first()).toBeVisible({ timeout: 15000 });

  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      easeEmph: style.getPropertyValue("--ease-emph").trim(),
      durTab: style.getPropertyValue("--dur-tab").trim(),
      durPush: style.getPropertyValue("--dur-push").trim(),
    };
  });
  expect(tokens.easeEmph).toBe("cubic-bezier(.05,.7,.1,1)");
  expect(tokens.durTab).toBe("150ms");
  expect(tokens.durPush).toBe("200ms");

  await page.locator('.home-feed-pane[data-pane="current"] .feed-sentinel').scrollIntoViewIfNeeded();
  const spinner = page.locator('.home-feed-pane[data-pane="current"] .hacx-feed-spinner');
  await expect(spinner).toBeVisible({ timeout: 5000 });
  const state = await spinner.evaluate((el) => {
    const computed = getComputedStyle(el);
    const animation = el.getAnimations()[0];
    return {
      name: computed.animationName,
      duration: computed.animationDuration,
      playState: animation?.playState,
    };
  });
  expect(state.name).toBe("hacx-spin");
  expect(state.duration).toBe("1.5s");
  expect(state.playState).toBe("running");
});

test("feed avatars are inline marble SVGs with no text and unique ids", async ({ page }) => {
  await openApp(page);
  const avatars = page.locator(".story:not(.story-detail) .story-side > .avatar");
  await expect(avatars.first()).toBeVisible({ timeout: 15000 });
  const first = avatars.first();
  expect(await first.locator(".avatar-marble > svg").count()).toBe(1);
  expect(
    await first.locator(".avatar-marble > svg").evaluate((el) => el.namespaceURI),
  ).toBe("http://www.w3.org/2000/svg");
  expect((await first.textContent())?.trim()).toBe("");
  expect(await first.locator("svg text").count()).toBe(0);

  // Marble blurs its colour layers by design, so assert inline markup and
  // collision-free useId references instead of the old no-filter rule.
  const ids = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll(".story:not(.story-detail) .story-side .avatar-marble")];
    return nodes.flatMap((node) =>
      [...node.querySelectorAll("[id]")].map((element) => element.id),
    );
  });
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
});

test("dark mode at 390x844 keeps the same cell spacing", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("hacx-preferences", JSON.stringify({ theme: "dark" })),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  const first = page.locator(".story:not(.story-detail)").first();
  await expect(first).toBeVisible({ timeout: 15000 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await first.evaluate((el) => getComputedStyle(el).padding)).toBe("12px 16px 8px");
  expect(
    await first.locator(".story-side > .avatar").evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return `${rect.width}x${rect.height}`;
    }),
  ).toBe("40x40");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  const ring = await first
    .locator(".story-side > .avatar")
    .evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).toContain("255, 255, 255");
});

test("desktop keeps the same cells without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  const first = page.locator(".story:not(.story-detail)").first();
  await expect(first).toBeVisible({ timeout: 15000 });
  expect(await first.evaluate((el) => getComputedStyle(el).padding)).toBe("12px 16px 8px");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
});

test("home feed loads the next page automatically on scroll (no Show more button)", async ({ page }) => {
  await openApp(page);
  const stories = page.locator('.screen-motion[data-active="true"] .story:not(.story-detail)');
  await expect(stories.first()).toBeVisible({ timeout: 15000 });
  const before = await stories.count();
  await expect(page.getByRole("button", { name: "Show more stories" })).toHaveCount(0);
  await page.locator('.home-feed-pane[data-pane="current"] .feed-sentinel').scrollIntoViewIfNeeded();
  await expect.poll(() => stories.count(), { timeout: 15000 }).toBeGreaterThan(before);
});

test("returning to a retained Home tab keeps auto-loading the next page", async ({ page }) => {
  await openApp(page);
  const tabs = page.getByRole("tablist", { name: "Home feed" });
  const stories = page.locator('.screen-motion[data-active="true"] [data-feed="foryou"] .story:not(.story-detail)');
  await expect(stories.first()).toBeVisible({ timeout: 15000 });

  await tabs.getByRole("tab", { name: "New" }).click();
  await expect(tabs.getByRole("tab", { name: "New" })).toHaveAttribute("aria-selected", "true");
  await expect(
    page.locator('.screen-motion[data-active="true"] [data-feed="new"] .story:not(.story-detail)').first(),
  ).toBeVisible({ timeout: 15000 });
  await tabs.getByRole("tab", { name: "For you" }).click();
  await expect(tabs.getByRole("tab", { name: "For you" })).toHaveAttribute("aria-selected", "true");
  await expect(stories.first()).toBeVisible({ timeout: 15000 });

  const before = await stories.count();
  await page.locator('[data-feed="foryou"] .feed-sentinel').scrollIntoViewIfNeeded();
  await expect.poll(() => stories.count(), { timeout: 15000 }).toBeGreaterThan(before);
});

test("infinite scroll requests each next page only once", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname !== "/api/hn") return;
    if (Number(url.searchParams.get("page") ?? "0") <= 0) return;
    requested.push(request.url());
  });
  await openApp(page);
  const stories = page.locator('.screen-motion[data-active="true"] .story:not(.story-detail)');
  await expect(stories.first()).toBeVisible({ timeout: 15000 });
  const before = await stories.count();
  await page.locator('.home-feed-pane[data-pane="current"] .feed-sentinel').scrollIntoViewIfNeeded();
  await expect.poll(() => stories.count(), { timeout: 15000 }).toBeGreaterThan(before);

  expect(requested.length).toBeGreaterThan(0);
  expect(new Set(requested).size).toBe(requested.length);
});

test("idle feed spinner and pull spinner do not tick", async ({ page }) => {
  await openApp(page);
  await expect(page.locator(".story:not(.story-detail)").first()).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => {
    const row = document.querySelector('.home-feed-pane[data-pane="current"] .loading-inline.feed-spinner');
    if (!row || row.hasAttribute("data-loading")) return "loading";
    const spin = row.querySelector(".hacx-feed-spinner")!.getAnimations()[0];
    return spin ? spin.playState : "none";
  })).toMatch(/paused|none/);
  const pull = await page.evaluate(() => document.querySelector(".main-column")!.getAnimations({ subtree: true }).filter(a => (a as CSSAnimation).animationName === "pull-spin").length);
  expect(pull).toBe(0);
});
