import { test } from "node:test";
import assert from "node:assert/strict";
import {
  copyQuoteLink,
  formatQuoteAuthor,
  formatQuoteDate,
  formatQuoteLink,
  normalizeQuote,
  normalizeQuoteText,
  pickSharePayload,
  quoteCardAltText,
  quoteCardFilename,
  renderQuoteCardCanvas,
  safeQuoteUrl,
  shareQuoteCard,
} from "../lib/quote-card.ts";

function withGlobals(overrides: Record<string, unknown>, fn: () => void | Promise<void>) {
  const prev = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    prev.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const restore = () => {
    for (const [key, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).finally === "function") return (out as Promise<void>).finally(restore);
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test("safeQuoteUrl accepts http/https, rejects unsafe schemes, and strips credentials", () => {
  assert.equal(safeQuoteUrl("https://news.ycombinator.com/item?id=1"), "https://news.ycombinator.com/item?id=1");
  assert.equal(safeQuoteUrl("  http://example.com/post "), "http://example.com/post");
  assert.equal(safeQuoteUrl("https://user:secret@example.com/path?a=1"), "https://example.com/path?a=1");
  assert.equal(safeQuoteUrl("javascript:alert(1)"), "");
  assert.equal(safeQuoteUrl("data:text/html,hi"), "");
  assert.equal(safeQuoteUrl("/relative/path"), "");
});

test("normalizeQuoteText preserves paragraphs, strips unsafe controls, and truncates without splitting graphemes", () => {
  assert.deepEqual(normalizeQuoteText("  one   line \r\n\r\n  two\tlines  "), { text: "one line\n\ntwo lines", truncated: false });
  assert.deepEqual(normalizeQuoteText("safe\u202Etext\u0000line\u2028next"), { text: "safetextline\nnext", truncated: false });
  assert.deepEqual(normalizeQuoteText("if (a < b) && c > d"), { text: "if (a < b) && c > d", truncated: false });
  const emoji = normalizeQuoteText(`hello world ${"😀".repeat(10)}`, 18);
  assert.equal(emoji.truncated, true);
  assert.ok(emoji.text.endsWith("…"));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji.text));
  assert.ok(!/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(emoji.text));
  const zwj = normalizeQuoteText(`${"👨‍👩‍👧‍👦".repeat(6)}`, 4);
  assert.equal(zwj.text, "👨‍👩‍👧‍👦👨‍👩‍👧‍👦👨‍👩‍👧‍👦…");
  assert.equal(zwj.truncated, true);
});

test("formatQuoteAuthor preserves bylines and publisher names without fabricating @ prefixes", () => {
  assert.equal(formatQuoteAuthor("Reuters"), "Reuters");
  assert.equal(formatQuoteAuthor("Stripe"), "Stripe");
  assert.equal(formatQuoteAuthor("pg"), "pg");
  assert.equal(formatQuoteAuthor("@dang"), "@dang");
  assert.equal(formatQuoteAuthor("Paul Graham"), "Paul Graham");
  assert.equal(formatQuoteAuthor("[deleted]"), "[deleted]");
  assert.equal(formatQuoteAuthor("example.com"), "example.com");
  assert.equal(formatQuoteAuthor("\u202EArs\nTechnica\t"), "Ars Technica");
  assert.equal(formatQuoteAuthor("  "), "");
});

test("formatQuoteLink and formatQuoteDate format attribution metadata accurately", () => {
  assert.equal(formatQuoteLink("https://www.news.ycombinator.com/item?id=42"), "news.ycombinator.com/item?id=42");
  assert.equal(formatQuoteLink("https://example.com/"), "example.com");
  assert.equal(formatQuoteLink("https://example.com:8080/post"), "example.com:8080/post");
  assert.equal(formatQuoteLink("javascript:alert(1)"), "");
  const long = formatQuoteLink(`https://example.com/${"a".repeat(80)}`);
  assert.ok(long.endsWith("…"));
  assert.equal(Array.from(long).length, 52);
  assert.equal(formatQuoteDate(1704067200), "Jan 1, 2024");
  assert.equal(formatQuoteDate(0), "");
  assert.equal(formatQuoteDate(1e20), "");
  assert.equal(formatQuoteDate(Number.NaN), "");
});

test("quoteCardFilename and quoteCardAltText reflect normalized attribution", () => {
  const quote = normalizeQuote({
    text: "Simple is hard.",
    author: "Reuters",
    sourceTitle: "On Simplicity",
    url: "https://news.ycombinator.com/item?id=99",
    timestamp: 1704067200,
    theme: "light",
  });
  assert.equal(quoteCardFilename(quote), "hacx-quote-reuters.png");
  assert.equal(quoteCardFilename(normalizeQuote({ text: "Hi", author: "日本語" })), "hacx-quote.png");
  assert.equal(quoteCardFilename(normalizeQuote({ text: "Hi", author: `${"a".repeat(31)} bob` })), `hacx-quote-${"a".repeat(31)}.png`);
  assert.equal(
    quoteCardAltText(quote),
    "Quote card: “Simple is hard.” by Reuters on Jan 1, 2024 from On Simplicity (news.ycombinator.com/item?id=99)",
  );
});

test("pickSharePayload selects the richest supported payload and shareQuoteCard handles abort and fallback", async () => {
  const quote = normalizeQuote({ text: "Hi", author: "Reuters", url: "https://example.com/a" });
  const file = new File([new Uint8Array([1])], "hacx-quote-reuters.png", { type: "image/png" });

  await withGlobals({
    navigator: {
      canShare: (data: ShareData) => !("url" in data) && !!data.files?.length,
      share: async (data: ShareData) => {
        assert.equal("url" in data, false);
        assert.equal(data.title, "Quote by Reuters");
      },
    },
  }, async () => {
    const picked = pickSharePayload(quote, file);
    assert.deepEqual(Object.keys(picked ?? {}), ["files", "title"]);
    assert.equal(await shareQuoteCard(quote, new Blob([new Uint8Array([1])], { type: "image/png" })), "shared");
  });

  let shareCalls = 0;
  await withGlobals({
    navigator: {
      canShare: () => true,
      share: async () => {
        shareCalls++;
        const err = new Error("User cancelled");
        err.name = "AbortError";
        throw err;
      },
    },
  }, async () => {
    assert.equal(await shareQuoteCard(quote, new Blob([new Uint8Array([1])], { type: "image/png" })), "cancelled");
    assert.equal(shareCalls, 1);
  });

  let downloaded = "";
  const created = { href: "", download: "", rel: "", click() { downloaded = this.download; }, remove() {} };
  await withGlobals({
    navigator: { canShare: () => true, share: async () => { throw new Error("NotAllowedError"); } },
    document: { createElement: () => created, body: { appendChild() {} } },
    URL: Object.assign(URL, { createObjectURL: () => "blob:mock", revokeObjectURL: () => {} }),
  }, async () => {
    assert.equal(await shareQuoteCard(quote, new Blob([new Uint8Array([1])], { type: "image/png" })), "downloaded");
    assert.equal(downloaded, "hacx-quote-reuters.png");
  });
});

test("renderQuoteCardCanvas adds single ellipsis on overflowed sourceTitle, wraps crowded bylines, and uses loaded font weights", () => {
  const drawn: string[] = [];
  const fonts: string[] = [];
  const fills: string[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    textBaseline: "",
    set font(value: string) { fonts.push(value); },
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillRect: (_x: number, _y: number, _w: number, _h: number) => { fills.push(ctx.fillStyle); },
    fillText: (text: string) => { drawn.push(text); },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arcTo() {}, fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, scale() {},
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  withGlobals({ document: { createElement: () => canvas } }, () => {
    const quote = normalizeQuote({
      text: "Hello world",
      author: "Reuters",
      sourceTitle: Array.from({ length: 40 }, (_, i) => `word${i}`).join(" "),
      url: "https://news.ycombinator.com/item?id=123",
      timestamp: 1704067200,
      theme: "dark",
    });
    renderQuoteCardCanvas(quote);
  });
  assert.equal(canvas.width, 1080);
  assert.ok(canvas.height >= 560);
  assert.equal(fills[0], "#000000");
  assert.ok(fonts.every((f) => !f.startsWith("650 ")));
  assert.ok(drawn.some((line) => line.startsWith("word") && line.endsWith("…") && !line.endsWith("……")));
  assert.ok(drawn.includes("Reuters"));
  assert.ok(!drawn.includes("@Reuters"));
  assert.ok(drawn.includes("hacx"));

  drawn.length = 0;
  withGlobals({ document: { createElement: () => canvas } }, () => {
    renderQuoteCardCanvas(normalizeQuote({
      text: "Short",
      author: "Very Long Publisher Name",
      timestamp: 1704067200,
    }), 460);
  });
  assert.ok(drawn.includes("Jan 1, 2024"));
  assert.ok(drawn.some((line) => line.startsWith("Very Long")));
});

test("copyQuoteLink validates URLs and writes sanitized links", async () => {
  let copied = "";
  await withGlobals({
    navigator: { clipboard: { writeText: async (text: string) => { copied = text; } } },
  }, async () => {
    await assert.rejects(() => copyQuoteLink("javascript:alert(1)"), /No valid link/);
    await copyQuoteLink("https://user:pass@example.com/x");
    assert.equal(copied, "https://example.com/x");
  });
});
