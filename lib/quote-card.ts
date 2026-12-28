export type QuoteCardTheme = "dark" | "light";
export interface QuoteCardInput {
  text: string;
  author?: string;
  sourceTitle?: string;
  url?: string;
  timestamp?: number; // Unix seconds
  theme?: QuoteCardTheme;
}
export interface NormalizedQuote {
  text: string; author: string; sourceTitle: string;
  url: string; linkLabel: string; dateLabel: string;
  theme: QuoteCardTheme; truncated: boolean;
}
export type ShareQuoteResult = "shared" | "downloaded" | "cancelled";

export const QUOTE_MAX_CHARS = 480;
export const QUOTE_CARD_WIDTH = 1080;
const QUOTE_MAX_LINES = 22;

const SANS = '"Geist Sans", ui-sans-serif, system-ui, -apple-system, sans-serif';
const MONO = '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
const PALETTES = {
  dark: { bg: "#000000", surface: "#0d0f12", text: "#e7e9ea", muted: "#8b98a5", line: "#2f3336", accent: "#ef622d" },
  light: { bg: "#ffffff", surface: "#ffffff", text: "#0f1419", muted: "#536471", line: "#e5eaee", accent: "#ef622d" },
} as const;
const UNSAFE_MULTILINE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const UNSAFE_INLINE_RE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const LINE_SEP_RE = /[\u2028\u2029]/g;
const TRAILING_PUNCT_RE = /[\s,.;:!?—–\-…]+$/;

const graphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
  return Array.from(text);
}

function clipGraphemes(text: string, maxChars: number): string {
  const chars = segmentGraphemes(text);
  return chars.length <= maxChars ? text : chars.slice(0, maxChars).join("");
}

function cleanInlineText(raw?: string): string {
  return (raw || "")
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(UNSAFE_INLINE_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function safeQuoteUrl(value?: string): string {
  try {
    const parsed = new URL((value || "").trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
    }
    return parsed.href;
  } catch { return ""; }
}

export function normalizeQuoteText(raw: string, maxChars = QUOTE_MAX_CHARS): { text: string; truncated: boolean } {
  const cleaned = (raw || "")
    .replace(LINE_SEP_RE, "\n")
    .replace(UNSAFE_MULTILINE_RE, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n")
    .trim();
  const chars = segmentGraphemes(cleaned);
  if (chars.length <= maxChars) return { text: cleaned, truncated: false };
  const limit = Math.max(1, maxChars - 1);
  const slice = chars.slice(0, limit).join("");
  const boundary = slice.lastIndexOf(" ");
  const cut = boundary > slice.length * 0.65 ? slice.slice(0, boundary) : slice;
  return { text: `${cut.replace(TRAILING_PUNCT_RE, "")}…`, truncated: true };
}

export function formatQuoteAuthor(raw?: string): string {
  return cleanInlineText(raw);
}

export function formatQuoteLink(url: string): string {
  const safe = safeQuoteUrl(url);
  if (!safe) return "";
  try {
    const parsed = new URL(safe);
    const raw = `${parsed.host.replace(/^www\./i, "")}${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
    return segmentGraphemes(raw).length > 52 ? `${clipGraphemes(raw, 51)}…` : raw;
  } catch { return ""; }
}

export function formatQuoteDate(timestamp?: number): string {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) return "";
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function normalizeQuote(input: QuoteCardInput): NormalizedQuote {
  const { text, truncated } = normalizeQuoteText(input.text);
  const url = safeQuoteUrl(input.url);
  return {
    text, truncated, url,
    author: formatQuoteAuthor(input.author),
    sourceTitle: cleanInlineText(input.sourceTitle),
    linkLabel: url ? formatQuoteLink(url) : "",
    dateLabel: formatQuoteDate(input.timestamp),
    theme: input.theme === "light" ? "light" : "dark",
  };
}

export function readSelectedQuote(): string {
  return typeof window === "undefined" ? "" : window.getSelection?.()?.toString().trim() || "";
}

export function quoteCardFilename(quote: NormalizedQuote): string {
  const slug = quote.author.replace(/^@/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/g, "");
  return slug ? `hacx-quote-${slug}.png` : "hacx-quote.png";
}

export function quoteCardAltText(quote: NormalizedQuote): string {
  const parts = [`“${quote.text}”`];
  if (quote.author) parts.push(`by ${quote.author}`);
  if (quote.dateLabel) parts.push(`on ${quote.dateLabel}`);
  if (quote.sourceTitle) parts.push(`from ${quote.sourceTitle}`);
  if (quote.linkLabel) parts.push(`(${quote.linkLabel})`);
  return `Quote card: ${parts.join(" ")}`;
}

function truncateWithEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  const base = text.replace(TRAILING_PUNCT_RE, "");
  if (!base) return ctx.measureText("…").width <= maxWidth ? "…" : "";
  if (ctx.measureText(`${base}…`).width <= maxWidth) return `${base}…`;
  const chars = segmentGraphemes(base);
  while (chars.length > 0 && ctx.measureText(`${chars.join("").trimEnd()}…`).width > maxWidth) chars.pop();
  const clipped = chars.join("").replace(TRAILING_PUNCT_RE, "");
  return clipped ? `${clipped}…` : (ctx.measureText("…").width <= maxWidth ? "…" : "");
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  return truncateWithEllipsis(ctx, text, maxWidth);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines?: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) { if (lines.length && lines[lines.length - 1] !== "") lines.push(""); continue; }
    let current = "";
    for (const word of para.split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (ctx.measureText(next).width <= maxWidth) { current = next; continue; }
      if (current) { lines.push(current); current = ""; }
      if (ctx.measureText(word).width <= maxWidth) { current = word; continue; }
      for (const ch of segmentGraphemes(word)) {
        if (current && ctx.measureText(current + ch).width > maxWidth) { lines.push(current); current = ch; }
        else current += ch;
      }
    }
    if (current) lines.push(current);
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (!maxLines || lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  while (kept.length > 1 && kept[kept.length - 1] === "") kept.pop();
  return [...kept.slice(0, -1), truncateWithEllipsis(ctx, kept[kept.length - 1], maxWidth)];
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawHacxMark(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, color: string) {
  ctx.save(); ctx.translate(x, y); ctx.scale(height / 531, height / 531); ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(46, 531); ctx.lineTo(192, 531); ctx.lineTo(576, 0); ctx.lineTo(431, 0); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(54, 0); ctx.lineTo(199, 0); ctx.lineTo(583, 531); ctx.lineTo(438, 531); ctx.closePath(); ctx.fill();
  ctx.restore();
}

export function renderQuoteCardCanvas(quote: NormalizedQuote, width = QUOTE_CARD_WIDTH): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image rendering is unavailable in this browser.");
  const p = PALETTES[quote.theme];
  const outer = 28, padX = 76, padY = 68, barGap = 28, innerW = width - outer * 2;
  const contentX = outer + padX + barGap, contentW = Math.max(80, innerW - padX * 2 - barGap);
  const textLen = segmentGraphemes(quote.text).length;
  const quoteSize = textLen > 300 ? 34 : textLen > 180 ? 40 : textLen > 90 ? 46 : 52;
  const quoteLH = Math.round(quoteSize * 1.36), paraGap = Math.round(quoteSize * 0.42);

  ctx.font = `500 ${quoteSize}px ${SANS}`;
  const quoteLines = wrapText(ctx, quote.text, contentW, QUOTE_MAX_LINES);
  const quoteH = quoteLines.reduce((sum, line) => sum + (line === "" ? paraGap : quoteLH), 0);
  ctx.font = `400 24px ${SANS}`;
  const titleLines = quote.sourceTitle ? wrapText(ctx, quote.sourceTitle, contentW, 2) : [];
  const hasByline = !!(quote.author || quote.dateLabel);
  const inlineDate = quote.dateLabel ? (quote.author ? ` · ${quote.dateLabel}` : quote.dateLabel) : "";
  ctx.font = `400 24px ${MONO}`;
  const inlineDateW = inlineDate ? ctx.measureText(inlineDate).width : 0;
  const stackByline = !!(quote.author && quote.dateLabel && contentW - inlineDateW < 120);
  const bylineH = hasByline ? (stackByline ? 70 : 40) : 0;
  const metaH = bylineH + (titleLines.length ? titleLines.length * 32 : 0);
  const footerH = 54, rawH = outer * 2 + padY * 2 + quoteH + (metaH ? 36 + metaH : 0) + 44 + footerH;
  const height = Math.max(560, rawH), extraY = Math.round((height - rawH) / 2);

  canvas.width = width; canvas.height = height;
  ctx.fillStyle = p.bg; ctx.fillRect(0, 0, width, height);
  roundedRect(ctx, outer, outer, innerW, height - outer * 2, 32);
  ctx.fillStyle = p.surface; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = p.line; ctx.stroke();

  const quoteTop = outer + padY + extraY;
  ctx.fillStyle = p.accent;
  roundedRect(ctx, outer + padX, quoteTop + 6, 5, Math.max(quoteLH - 12, quoteH - 12), 3);
  ctx.fill();

  ctx.font = `500 ${quoteSize}px ${SANS}`; ctx.fillStyle = p.text; ctx.textBaseline = "top";
  let y = quoteTop;
  for (const line of quoteLines) {
    if (line === "") { y += paraGap; continue; }
    ctx.fillText(line, contentX, y); y += quoteLH;
  }

  if (metaH) {
    y += 36;
    if (hasByline) {
      if (stackByline) {
        ctx.font = `600 26px ${SANS}`; ctx.fillStyle = p.text;
        ctx.fillText(fitText(ctx, quote.author, contentW), contentX, y);
        ctx.font = `400 24px ${MONO}`; ctx.fillStyle = p.muted;
        ctx.fillText(fitText(ctx, quote.dateLabel, contentW), contentX, y + 34);
      } else {
        let x = contentX;
        if (quote.author) {
          ctx.font = `600 26px ${SANS}`; ctx.fillStyle = p.text;
          const authorText = fitText(ctx, quote.author, Math.max(0, contentW - inlineDateW));
          ctx.fillText(authorText, x, y); x += ctx.measureText(authorText).width;
        }
        if (inlineDate) {
          ctx.font = `400 24px ${MONO}`; ctx.fillStyle = p.muted;
          ctx.fillText(fitText(ctx, inlineDate, Math.max(0, contentW - (x - contentX))), x, y + 2);
        }
      }
      y += bylineH;
    }
    if (titleLines.length) {
      ctx.font = `400 24px ${SANS}`; ctx.fillStyle = p.muted;
      for (const line of titleLines) { ctx.fillText(line, contentX, y); y += 32; }
    }
  }

  const footerTop = height - outer - padY - footerH, textY = footerTop + 26, markH = 18;
  const markW = Math.round((630 / 531) * markH), brandRight = width - outer - padX;
  ctx.strokeStyle = p.line; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(outer + padX, footerTop); ctx.lineTo(brandRight, footerTop); ctx.stroke();

  ctx.save();
  if ("direction" in ctx) ctx.direction = "ltr";
  ctx.textBaseline = "middle";
  ctx.font = `700 25px ${SANS}`; ctx.fillStyle = p.text;
  const wordW = ctx.measureText("hacx").width;
  drawHacxMark(ctx, brandRight - wordW - markW - 10, textY - markH / 2 - 1, markH, p.accent);
  ctx.fillText("hacx", brandRight - wordW, textY);
  const linkMaxW = innerW - padX * 2 - (markW + 10 + wordW) - 24;
  if (quote.linkLabel && linkMaxW >= 40) {
    ctx.font = `400 21px ${MONO}`; ctx.fillStyle = p.muted;
    ctx.fillText(fitText(ctx, quote.linkLabel, linkMaxW), outer + padX, textY);
  }
  ctx.restore();
  return canvas;
}

export function quoteCardToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn’t create quote image."))), "image/png");
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Couldn’t create quote image."));
    }
  });
}

export function pickSharePayload(quote: NormalizedQuote, file: File): ShareData | null {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return null;
  const title = quote.author ? `Quote by ${quote.author}` : "Quote from Hacx";
  const candidates: ShareData[] = [
    ...(quote.url ? [{ files: [file], title, url: quote.url }] : []),
    { files: [file], title },
    { files: [file] },
  ];
  for (const data of candidates) {
    try { if (navigator.canShare(data)) return data; } catch { /* try narrower payload */ }
  }
  return null;
}

export function canNativeShareFile(file: File): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  try { return navigator.canShare({ files: [file] }); } catch { return false; }
}

export function downloadQuoteBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: filename, rel: "noopener" });
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function shareQuoteCard(quote: NormalizedQuote, blob: Blob): Promise<ShareQuoteResult> {
  const filename = quoteCardFilename(quote);
  if (typeof File !== "undefined") {
    const file = new File([blob], filename, { type: "image/png" });
    const payload = pickSharePayload(quote, file);
    if (payload) {
      try {
        await navigator.share(payload);
        return "shared";
      } catch (error) {
        if ((error as { name?: unknown })?.name === "AbortError") return "cancelled";
      }
    }
  }
  downloadQuoteBlob(blob, filename);
  return "downloaded";
}

export async function copyQuoteLink(url: string): Promise<void> {
  const safe = safeQuoteUrl(url);
  if (!safe) throw new Error("No valid link to copy.");
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(safe);
    return;
  }
  if (typeof document !== "undefined" && typeof document.execCommand === "function") {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const area = Object.assign(document.createElement("textarea"), { value: safe, readOnly: true });
    area.setAttribute("aria-hidden", "true");
    area.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0";
    document.body.appendChild(area);
    try {
      area.select();
      if (!document.execCommand("copy")) throw new Error("Clipboard isn’t available in this browser.");
      return;
    } finally {
      area.remove();
      prev?.focus?.({ preventScroll: true });
    }
  }
  throw new Error("Clipboard isn’t available in this browser.");
}
