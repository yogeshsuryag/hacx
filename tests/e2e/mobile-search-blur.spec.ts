import { test, expect, type Page } from "@playwright/test";

type BlurOverlay = {
  className: string;
  backdropFilter: string;
  zIndex: number;
  coversTarget: boolean;
};

type AccountButtonState = {
  topbarBackground: string;
  topbarPointerEvents: string;
  topbarFilter: string;
  topbarZ: number;
  titleVisibility: string;
  buttonPointerEvents: string;
  buttonFilter: string;
  buttonRect: { x: number; y: number; width: number; height: number };
  buttonReceivesHit: boolean;
  overlays: BlurOverlay[];
};

const MOBILE_DESTINATIONS = ["Home", "Search", "Notifications", "Bookmarks", "Find"];

async function openGuestApp(page: Page, url: string) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.goto(url);
  await account;
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
}

async function waitForTab(page: Page, label: string) {
  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(nav.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0);
}

async function inspectAccountButton(page: Page): Promise<AccountButtonState> {
  return page.evaluate(() => {
    const topbar = document.querySelector<HTMLElement>(".mobile-topbar");
    const button = topbar?.querySelector<HTMLButtonElement>(".mobile-avatar-trigger");
    const title = topbar?.querySelector<HTMLElement>("strong");
    if (!topbar || !button || !title) {
      throw new Error("Expected mobile topbar, account button, and title to be mounted");
    }

    const targetRect = button.getBoundingClientRect();
    const topbarStyle = getComputedStyle(topbar);
    const buttonStyle = getComputedStyle(button);
    const titleStyle = getComputedStyle(title);
    const parseZ = (value: string) => (value === "auto" ? Number.NaN : Number.parseInt(value, 10));
    const topbarZ = parseZ(topbarStyle.zIndex);
    const baseZ = Number.isNaN(topbarZ) ? 0 : topbarZ;

    const effectiveZ = (el: Element): number => {
      let z: number | null = null;
      for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        const parsed = parseZ(style.zIndex);
        const createsContext =
          (style.position !== "static" && !Number.isNaN(parsed)) ||
          style.transform !== "none" ||
          style.opacity !== "1" ||
          style.filter !== "none" ||
          style.isolation === "isolate";
        if (createsContext) {
          z = Number.isNaN(parsed) ? 0 : parsed;
        }
      }
      return z ?? 0;
    };

    const readBlur = (el: Element) => {
      const style = getComputedStyle(el);
      const value = style.backdropFilter || style.getPropertyValue("-webkit-backdrop-filter");
      const match = value.match(/blur\(([\d.]+)px\)/);
      return match && Number(match[1]) > 0 ? value : null;
    };

    const overlays: BlurOverlay[] = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el === topbar || topbar.contains(el) || el.contains(topbar)) continue;
      if (el.closest("[hidden]") || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const backdropFilter = readBlur(el);
      if (!backdropFilter) continue;

      const rect = el.getBoundingClientRect();
      const overlaps =
        rect.right > targetRect.left + 0.5 &&
        rect.left < targetRect.right - 0.5 &&
        rect.bottom > targetRect.top + 0.5 &&
        rect.top < targetRect.bottom - 0.5;
      if (!overlaps) continue;

      const zIndex = effectiveZ(el);
      const paintsAbove =
        zIndex > baseZ ||
        (zIndex === baseZ && Boolean(topbar.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (!paintsAbove) continue;

      const coversTarget =
        rect.left <= targetRect.left + 0.5 &&
        rect.top <= targetRect.top + 0.5 &&
        rect.right >= targetRect.right - 0.5 &&
        rect.bottom >= targetRect.bottom - 0.5;
      overlays.push({
        className: typeof el.className === "string" ? el.className : "",
        backdropFilter,
        zIndex,
        coversTarget,
      });
    }

    const hit = document.elementFromPoint(
      targetRect.left + targetRect.width / 2,
      targetRect.top + targetRect.height / 2,
    );
    return {
      topbarBackground: topbarStyle.backgroundColor,
      topbarPointerEvents: topbarStyle.pointerEvents,
      topbarFilter: topbarStyle.filter,
      topbarZ: baseZ,
      titleVisibility: titleStyle.visibility,
      buttonPointerEvents: buttonStyle.pointerEvents,
      buttonFilter: buttonStyle.filter,
      buttonRect: {
        x: targetRect.left,
        y: targetRect.top,
        width: targetRect.width,
        height: targetRect.height,
      },
      buttonReceivesHit: Boolean(hit && (hit === button || button.contains(hit))),
      overlays,
    };
  });
}

// Design audit (Dec 29): the mobile search header starts after the account
// button instead of covering it, so the avatar stays sharp and tappable.
async function expectSearchHeaderClearOfAccountButton(page: Page) {
  const state = await inspectAccountButton(page);
  expect(state.topbarBackground).toBe("rgba(0, 0, 0, 0)");
  expect(state.topbarPointerEvents).toBe("none");
  expect(state.titleVisibility).toBe("hidden");
  expect(state.buttonPointerEvents).toBe("auto");
  expect(state.buttonReceivesHit).toBe(true);
  expect(state.buttonFilter).toBe("none");
  expect(state.overlays).toEqual([]);
  const field = await page.locator('.screen-motion[data-active="true"] .explore-search').boundingBox();
  expect(field).not.toBeNull();
  expect(field!.x).toBeGreaterThanOrEqual(state.buttonRect.x + state.buttonRect.width - 0.5);
}

function expectSharpAccessibleAccountButton(state: AccountButtonState) {
  expect(state.topbarBackground).not.toBe("rgba(0, 0, 0, 0)");
  expect(state.topbarBackground).not.toBe("transparent");
  expect(state.topbarPointerEvents).not.toBe("none");
  expect(state.topbarFilter).toBe("none");
  expect(state.titleVisibility).toBe("visible");
  expect(state.buttonFilter).toBe("none");
  expect(state.buttonRect.width).toBeGreaterThanOrEqual(44);
  expect(state.buttonRect.height).toBeGreaterThanOrEqual(44);
  expect(state.buttonReceivesHit).toBe(true);
  expect(state.overlays).toEqual([]);
}

async function expectAccountMenuRoundTrip(page: Page) {
  const trigger = page.locator(".mobile-topbar").getByRole("button", { name: "Open navigation menu" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Account menu" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Profile", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
}

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test("mobile search header intentionally blurs the account button and restores it on leave", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGuestApp(page, "/feed");
  await waitForTab(page, "Home");

  await expect(page.locator(".mobile-topbar .mobile-avatar-trigger")).toBeVisible();
  expectSharpAccessibleAccountButton(await inspectAccountButton(page));

  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await nav.getByRole("button", { name: "Search", exact: true }).click();
  await waitForTab(page, "Search");
  await expect(page.locator('.screen-motion[data-active="true"] .explore-search')).toBeVisible();
  await expectSearchHeaderClearOfAccountButton(page);

  const searchInput = page.getByRole("searchbox", { name: "Search Hacker News" });
  await searchInput.focus();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expectSearchHeaderClearOfAccountButton(page);

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  await expectSearchHeaderClearOfAccountButton(page);

  await nav.getByRole("button", { name: "Home", exact: true }).click();
  await waitForTab(page, "Home");
  await expect(page.locator('.screen-motion[data-active="true"] .explore-search')).toHaveCount(0);
  await expect.poll(async () => (await inspectAccountButton(page)).overlays.length).toBe(0);
  expectSharpAccessibleAccountButton(await inspectAccountButton(page));
  await expectAccountMenuRoundTrip(page);
});

test("mobile search blur and leave recovery hold in dark mode with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await openGuestApp(page, "/feed?view=explore");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await waitForTab(page, "Search");
  await expect(page.locator('.screen-motion[data-active="true"] .explore-search')).toBeVisible();
  await expectSearchHeaderClearOfAccountButton(page);

  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await nav.getByRole("button", { name: "Notifications", exact: true }).click();
  await waitForTab(page, "Notifications");
  await expect(page.locator(".mobile-topbar > strong")).toHaveText("Notifications");
  await expect.poll(async () => (await inspectAccountButton(page)).overlays.length).toBe(0);
  expectSharpAccessibleAccountButton(await inspectAccountButton(page));
  await expectAccountMenuRoundTrip(page);
});

test("narrow mobile island keeps five destinations, Find conversation icon, sidebar profile, and no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await openGuestApp(page, "/feed");
  await waitForTab(page, "Home");
  await expectNoHorizontalOverflow(page);

  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  const navButtons = nav.getByRole("button");
  await expect(navButtons).toHaveCount(5);
  await expect(nav.getByRole("button", { name: "Profile", exact: true })).toHaveCount(0);
  const labels = await navButtons.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(labels).toEqual(MOBILE_DESTINATIONS);

  const layout = await nav.evaluate((element) => {
    const navRect = element.getBoundingClientRect();
    const buttonRects = [...element.querySelectorAll("button")].map((button) => {
      const r = button.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    });
    return { navLeft: navRect.left, navRight: navRect.right, buttonRects };
  });
  expect(layout.navLeft).toBeGreaterThanOrEqual(0);
  expect(layout.navRight).toBeLessThanOrEqual(320);
  for (const rect of layout.buttonRects) {
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.left).toBeGreaterThanOrEqual(layout.navLeft - 0.5);
    expect(rect.right).toBeLessThanOrEqual(layout.navRight + 0.5);
  }

  const findButton = nav.getByRole("button", { name: "Find", exact: true });
  await expect(findButton.locator("svg.lucide-messages-square")).toHaveCount(2);
  await expect(findButton.locator("svg.lucide-user-round")).toHaveCount(0);

  await nav.getByRole("button", { name: "Search", exact: true }).click();
  await waitForTab(page, "Search");
  await expectNoHorizontalOverflow(page);

  const assertFieldClearsAccountButton = async () => {
    const avatarBox = await page.locator(".mobile-topbar .mobile-avatar-trigger").boundingBox();
    const fieldBox = await page.locator('.screen-motion[data-active="true"] .explore-search .search-field').boundingBox();
    expect(avatarBox).not.toBeNull();
    expect(fieldBox).not.toBeNull();
    expect(fieldBox!.x).toBeGreaterThanOrEqual(avatarBox!.x + avatarBox!.width - 0.5);
  };

  await assertFieldClearsAccountButton();
  await page.getByRole("searchbox", { name: "Search Hacker News" }).focus();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await assertFieldClearsAccountButton();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await findButton.click();
  await waitForTab(page, "Find");
  await expectNoHorizontalOverflow(page);

  await page.locator(".mobile-topbar").getByRole("button", { name: "Open navigation menu" }).click();
  const dialog = page.getByRole("dialog", { name: "Account menu" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(page.locator('.screen-motion[data-active="true"] section[aria-label="Profile"]')).toBeVisible();
  await expect(page.getByText("You’re not signed in")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
