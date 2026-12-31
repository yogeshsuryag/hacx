import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 320, height: 720 } });

test("library search finds authors and domains and recovers from an empty result", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("hacx-library-guest", JSON.stringify([{
    kind: "bookmark", target: "1000", created: Date.now(),
    data: { id: 1000, type: "story", title: "Saved story", url: "https://example.test/story", by: "reader-ada", time: 1709999997 },
  }])));
  await page.goto("/feed?view=bookmarks");
  const input = page.getByRole("searchbox", { name: "Search your library" });
  const story = page.getByText("Saved story", { exact: true });
  await expect(story).toBeVisible();
  for (const term of ["  READER-ada ", "example.test"]) {
    await input.fill(term);
    await expect(story).toBeVisible();
  }
  await input.fill("missing");
  await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(story).toBeVisible();
  await input.fill("missing");
  await input.press("Escape");
  await expect(input).toHaveValue("");
  await page.getByRole("tab", { name: "Bookmarks" }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Reading history" })).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("placeholder", "Search reading history");
});

test("profile tabs fit a narrow phone and the whole share action is reachable", async ({ page }) => {
  await page.goto("/feed?user=fixture");
  const tabs = page.locator(".profile-tabs");
  await expect(tabs).toBeVisible();
  expect(await tabs.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const more = page.getByRole("button", { name: "More profile options" });
  await more.click();
  const share = page.getByRole("button", { name: "Share profile" });
  await expect(share).toBeVisible();
  expect(await share.evaluate(el => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.x + 12, box.bottom - 4)?.closest("button") === el;
  })).toBe(true);
  await share.press("Escape");
  await expect(share).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await tabs.getByRole("tab").first().click();
  await expect(share).toBeHidden();
});

test("settings keep topic labels in place and the whole switch row works", async ({ page }) => {
  await page.goto("/feed?view=settings");
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
  const topic = page.getByRole("button", { name: "Programming", exact: true });
  const before = await topic.boundingBox();
  await topic.click();
  await expect(topic).toHaveAttribute("aria-pressed", "true");
  expect(await topic.boundingBox()).toEqual(before);
  const compact = page.getByRole("switch", { name: "Compact feed" });
  await expect(compact).toBeChecked();
  await page.getByText("Compact feed", { exact: true }).click();
  await expect(compact).not.toBeChecked();
  await page.reload();
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
  await expect(compact).not.toBeChecked();
  const dark = page.getByRole("button", { name: "Dark", exact: true });
  await dark.click();
  await expect(dark).toHaveAttribute("aria-pressed", "true");
});

test("an expired session restores the guest library without overwriting it", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hacx-identity", JSON.stringify({ id: "former" }));
    for (const owner of ["guest", "former"]) {
      localStorage.setItem("hacx-library-" + owner, JSON.stringify([{
        kind: "bookmark", target: "1000", created: Date.now(),
        data: { id: 1000, type: "story", title: owner + " bookmark", by: "fixture", time: 1709999997 },
      }]));
    }
  });
  await page.route("**/api/account", route => route.fulfill({ json: { user: null } }));
  await page.goto("/feed?view=bookmarks");
  await expect(page.getByText("guest bookmark", { exact: true })).toBeVisible();
  await expect(page.getByText("former bookmark", { exact: true })).toHaveCount(0);
  for (const owner of ["guest", "former"]) {
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!)[0].data.title, "hacx-library-" + owner))
      .toBe(owner + " bookmark");
  }
});

test("undoing a bookmark removal syncs it back to the same account", async ({ page }) => {
  await page.context().addCookies([{ name: "hacx_e2e_session", value: "fixture", url: "http://127.0.0.1" }]);
  const entry = {
    kind: "bookmark", target: "1000", created: Date.now(),
    data: { id: 1000, type: "story", title: "Synced bookmark", by: "fixture", time: 1709999997 },
  };
  const removed: boolean[] = [];
  await page.route(/\/api\/social(\?|$)/, route => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { saved: removed.at(-1) ? [] : [entry], preferences: {} } });
    }
    const body = route.request().postDataJSON();
    if (body.kind === "bookmark") {
      expect(body.owner).toBe("fixture");
      expect(body.target).toBe(entry.target);
      removed.push(body.remove);
    }
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/feed?view=bookmarks");
  await page.getByRole("button", { name: "Remove bookmark" }).click();
  await expect.poll(() => removed).toEqual([true]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => removed).toEqual([true, false]);
  await page.reload();
  await expect(page.getByText("Synced bookmark", { exact: true })).toBeVisible();
});
