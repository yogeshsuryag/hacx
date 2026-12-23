import { test, expect, type Locator, type Page } from "@playwright/test";

// The production Worker renders in UTC, so a viewer in Asia/Calcutta used to
// get a different timestamp string on hydration (React #418). Both screenshots
// of the page must now agree before the Clock context flips to local time.
test.use({ timezoneId: "Asia/Calcutta" });

type ConsoleEntry = { source: "pageerror" | "console"; text: string };

function watchHydrationErrors(page: Page, entries: ConsoleEntry[]) {
  page.on("pageerror", error => entries.push({ source: "pageerror", text: error.message }));
  page.on("console", message => {
    if (message.type() === "error") entries.push({ source: "console", text: message.text() });
  });
}

function hydrationErrors(entries: ConsoleEntry[]) {
  return entries.filter(entry => /418|Hydration|hydrat/i.test(entry.text));
}

// The offline fixture reports created: 1 (1970), so the profile hides the
// Joined line. Rewrite only the browser-side API response to give it a 2007
// date; the fixture file and every other journey stay untouched.
async function openProfileWithJoinedDate(page: Page) {
  await page.route(
    url => url.pathname === "/api/hn" && url.searchParams.get("action") === "user",
    async route => {
      const response = await route.fetch();
      const body = await response.json();
      body.user = { ...body.user, created: 1172937600 }; // 2007-03-05T00:00:00Z
      await route.fulfill({ response, json: body });
    },
  );
  await page.goto("/feed?user=fixture");
  await expect(page.getByRole("tablist", { name: "fixture's activity" })).toBeVisible({ timeout: 15000 });
}

// Share must sit flush against bookmark at the right edge of the action row.
async function expectEndGroupGeometry(scope: Locator) {
  const actions = scope.locator(".story-actions");
  await expect(actions).toBeVisible();
  const bookmark = actions.getByRole("button", { name: /bookmark/i });
  const share = actions.getByRole("button", { name: "Share post" });
  const b = await bookmark.boundingBox();
  const s = await share.boundingBox();
  const row = await actions.boundingBox();
  // The detail row has 12px of right padding; the feed row has none. Compare
  // against the row's content edge so both layouts are checked the same way.
  const padRight = await actions.evaluate(el => parseFloat(getComputedStyle(el).paddingRight) || 0);
  expect(b, "bookmark button must be visible").not.toBeNull();
  expect(s, "share button must be visible").not.toBeNull();
  expect(row, "action row must be visible").not.toBeNull();
  expect(b!.width, "bookmark width").toBeGreaterThanOrEqual(44);
  expect(b!.height, "bookmark height").toBeGreaterThanOrEqual(44);
  expect(s!.width, "share width").toBeGreaterThanOrEqual(44);
  expect(s!.height, "share height").toBeGreaterThanOrEqual(44);
  expect(Math.abs(s!.x - (b!.x + b!.width)), "share must touch bookmark").toBeLessThanOrEqual(4);
  expect(Math.abs(row!.x + row!.width - padRight - (s!.x + s!.width)), "group must hug the row's right edge").toBeLessThanOrEqual(4);
}

test("post detail renders time and action group without hydration errors in Asia/Calcutta", async ({ page }) => {
  const errors: ConsoleEntry[] = [];
  watchHydrationErrors(page, errors);

  await page.goto("/feed?post=1000");
  const detail = page.locator(".story-detail").first();
  await expect(detail).toBeVisible({ timeout: 15000 });

  const stamp = detail.locator(".detail-timestamp time");
  await expect(stamp).toBeVisible();
  await expect(stamp).toHaveAttribute("dateTime", "2024-03-09T16:00:00.000Z");
  await expect(stamp).toContainText("Mar 9, 2024");

  // The header's short date must use the viewer's zone too, matching the detail line.
  const header = detail.locator("time").first();
  await expect(header).not.toHaveAttribute("title", /UTC/);
  const expected = await header.evaluate(el => {
    const d = new Date(el.getAttribute("datetime") || "");
    return d.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
  });
  expect(expected).toBe("Mar 9, 2024");
  await expect(header).toHaveText(expected);
  const headerDay = await header.evaluate(el => new Date(el.getAttribute("datetime") || "").toLocaleDateString("en-CA"));
  const detailDay = await stamp.evaluate(el => new Date(el.getAttribute("datetime") || "").toLocaleDateString("en-CA"));
  expect(headerDay).toBe(detailDay);

  await expectEndGroupGeometry(detail);
  expect(hydrationErrors(errors), hydrationErrors(errors).map(e => `${e.source}: ${e.text}`).join("\n")).toEqual([]);
});

test("profile Joined date renders without hydration errors in Asia/Calcutta", async ({ page }) => {
  const errors: ConsoleEntry[] = [];
  watchHydrationErrors(page, errors);

  await openProfileWithJoinedDate(page);
  await expect(page.getByText(/Joined\s+March 2007/)).toBeVisible({ timeout: 15000 });
  expect(hydrationErrors(errors), hydrationErrors(errors).map(e => `${e.source}: ${e.text}`).join("\n")).toEqual([]);
});

test("feed action group keeps bookmark and share together on the right", async ({ page }) => {
  const errors: ConsoleEntry[] = [];
  watchHydrationErrors(page, errors);

  const account = page.waitForResponse(response => new URL(response.url()).pathname === "/api/account");
  await page.goto("/feed");
  await account;
  const row = page.locator(".story:not(.story-detail)").first();
  await expect(row).toBeVisible({ timeout: 15000 });
  await expectEndGroupGeometry(row);
  expect(hydrationErrors(errors), hydrationErrors(errors).map(e => `${e.source}: ${e.text}`).join("\n")).toEqual([]);
});
