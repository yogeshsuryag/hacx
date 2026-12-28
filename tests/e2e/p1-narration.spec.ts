import { test, expect, type Page } from "@playwright/test";

const readerUrl = "/feed?view=reader&article=1987";
const activeReader = '.screen-motion[data-active="true"] .x-article';

type SpeechState = { calls: string[]; spoken: string[]; speaking: boolean; paused: boolean };
type SpeechWin = Window & { __speech: SpeechState };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

const readSpeech = (page: Page) => page.evaluate(() => (window as unknown as SpeechWin).__speech);

async function installSpeechDouble(page: Page) {
  await page.addInitScript(() => {
    const state = { calls: [] as string[], spoken: [] as string[], speaking: false, paused: false };
    let current: { onpause?: () => void } | null = null;
    class FakeUtterance {
      text: string;
      rate = 1;
      onpause?: () => void;
      onend?: () => void;
      onerror?: (event: { error: string }) => void;
      constructor(text: string) { this.text = String(text); }
    }
    const synth = {
      get speaking() { return state.speaking; },
      get paused() { return state.paused; },
      pending: false,
      speak(u: FakeUtterance) {
        current = u; state.speaking = true; state.paused = false;
        state.calls.push("speak"); state.spoken.push(u.text);
      },
      pause() {
        if (!state.speaking) return;
        state.paused = true; state.calls.push("pause"); current?.onpause?.();
      },
      resume() {
        if (!state.speaking) return;
        state.paused = false; state.calls.push("resume");
      },
      cancel() {
        current = null; state.speaking = false; state.paused = false; state.calls.push("cancel");
      },
      getVoices() { return []; },
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, writable: true, value: FakeUtterance });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
    Object.defineProperty(window, "__speech", { configurable: true, value: state });
  });
}

async function openReader(page: Page) {
  await page.goto(readerUrl);
  const article = page.locator(activeReader);
  await expect(article.locator(".reader-content")).toBeVisible({ timeout: 15000 });
  return article;
}

test("plays, pauses, and resumes narration from article-toprow", async ({ page }) => {
  await installSpeechDouble(page);
  const article = await openReader(page);
  const narration = article.locator(".article-toprow .reader-narration");
  const trigger = narration.locator(".reader-narration-trigger");

  await expect(trigger).toHaveAccessibleName("Listen to article");
  const box = (await trigger.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  await trigger.click();
  const bar = narration.locator(".reader-narration-bar");
  const status = narration.getByRole("status");
  await expect(bar).toHaveAccessibleName("Article narration");
  await expect(status).toContainText(/Playing paragraph 1 of \d+/);
  await expect(bar.getByRole("button", { name: "Pause" })).toBeFocused();
  await expect(article.locator('[data-narration-active="true"]')).toHaveText("Long read fixture essay");
  expect(await readSpeech(page)).toMatchObject({ speaking: true, paused: false, spoken: ["Long read fixture essay"] });

  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await expect(status).toContainText(/Paused at paragraph 1 of \d+/);
  expect((await readSpeech(page)).paused).toBe(true);

  await bar.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(status).toContainText(/Playing paragraph 1 of \d+/);
  expect(await readSpeech(page)).toMatchObject({ calls: ["cancel", "speak", "pause", "resume"], speaking: true, paused: false });
});

test("stops narration and clears highlight on navigation back", async ({ page }) => {
  await installSpeechDouble(page);
  const article = await openReader(page);
  await article.locator(".article-toprow .reader-narration-trigger").click();
  await expect(article.locator(".reader-narration-bar")).toBeVisible();
  await expect(article.locator('[data-narration-active="true"]')).toHaveCount(1);
  const cancels = (await readSpeech(page)).calls.filter(c => c === "cancel").length;

  await article.locator(".article-toprow").getByRole("button", { name: "Back to post" }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
  await expect.poll(async () => (await readSpeech(page)).calls.filter(c => c === "cancel").length).toBeGreaterThan(cancels);
  expect(await readSpeech(page)).toMatchObject({ speaking: false, paused: false });
  await expect(page.locator('[data-narration-active="true"]')).toHaveCount(0);
});

test("hides narration controls gracefully when SpeechSynthesis is unsupported", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { speechSynthesis?: unknown }).speechSynthesis;
    delete (Window.prototype as { speechSynthesis?: unknown }).speechSynthesis;
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, writable: true, value: undefined });
  });
  const toprow = (await openReader(page)).locator(".article-toprow");
  await expect(toprow.locator(".reader-narration")).toHaveCount(0);
  await expect(toprow.getByRole("alert")).toHaveCount(0);
  await expect(toprow.getByRole("button", { name: "Back to post" })).toBeVisible();
  await expect(toprow.getByRole("button", { name: "Text settings" })).toBeVisible();
});
