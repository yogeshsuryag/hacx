"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, CircleAlert, Download, Link2, Share2 } from "lucide-react";
import { Dialog } from "@/components/common";
import {
  canNativeShareFile, copyQuoteLink, downloadQuoteBlob, normalizeQuote,
  quoteCardAltText, quoteCardFilename, quoteCardToBlob, renderQuoteCardCanvas,
  shareQuoteCard, type QuoteCardInput, type QuoteCardTheme,
} from "@/lib/quote-card";
import "./quote-card.css";

interface QuoteCardProps extends Omit<QuoteCardInput, "theme"> {
  initialTheme?: QuoteCardTheme;
  onClose: () => void;
}
type RenderedCard = { url: string; blob: Blob; width: number; height: number; nativeShare: boolean };

function defaultTheme(): QuoteCardTheme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function QuoteCard({ text, author, sourceTitle, url, timestamp, initialTheme, onClose }: QuoteCardProps) {
  const [theme, setTheme] = useState<QuoteCardTheme>(() => initialTheme ?? defaultTheme());
  const [card, setCard] = useState<RenderedCard | null>(null);
  const [renderError, setRenderError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const quote = useMemo(
    () => normalizeQuote({ text, author, sourceTitle, url, timestamp, theme }),
    [text, author, sourceTitle, url, timestamp, theme],
  );
  const altText = useMemo(() => quoteCardAltText(quote), [quote]);
  const emptyError = quote.text ? "" : "Select text to create a quote image.";

  useEffect(() => {
    if (!quote.text) return;
    let cancelled = false;
    let objectUrl = "";
    (async () => {
      try {
        await document.fonts?.ready?.catch(() => undefined);
        if (cancelled) return;
        const canvas = renderQuoteCardCanvas(quote);
        const blob = await quoteCardToBlob(canvas);
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        const nativeShare = typeof File !== "undefined" && canNativeShareFile(new File([blob], quoteCardFilename(quote), { type: "image/png" }));
        setRenderError("");
        setCard({ url: objectUrl, blob, width: canvas.width, height: canvas.height, nativeShare });
      } catch (err) {
        if (!cancelled) {
          setCard(null);
          setRenderError(err instanceof Error ? err.message : "Couldn’t create quote image.");
        }
      }
    })();
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [quote]);

  async function runShare() {
    if (!card || busy) return;
    setBusy(true); setActionError(""); setStatus("");
    try {
      const result = await shareQuoteCard(quote, card.blob);
      if (result === "shared") setStatus("Shared");
      else if (result === "downloaded") setStatus("Saved");
    } catch (err) { setActionError(err instanceof Error ? err.message : "Couldn’t share quote image."); }
    finally { setBusy(false); }
  }

  function runDownload() {
    if (!card || busy) return;
    setActionError(""); setStatus("");
    try { downloadQuoteBlob(card.blob, quoteCardFilename(quote)); setStatus("Saved"); }
    catch (err) { setActionError(err instanceof Error ? err.message : "Couldn’t save quote image."); }
  }

  async function runCopyLink() {
    if (!quote.url || busy) return;
    setActionError(""); setStatus("");
    try { await copyQuoteLink(quote.url); setStatus("Link copied"); }
    catch (err) { setActionError(err instanceof Error ? err.message : "Couldn’t copy link."); }
  }

  const activeCard = quote.text ? card : null;
  const error = emptyError || renderError || actionError;

  return (
    <Dialog close={onClose} className="quote-dialog" label="Share quote">
      <div className="quote-sheet">
        <header className="quote-header"><h2>Share quote</h2></header>
        <figure className="quote-stage" aria-label="Quote image preview" aria-busy={!!quote.text && !activeCard && !renderError}>
          {activeCard ? (
            <img src={activeCard.url} alt={altText} width={activeCard.width} height={activeCard.height} className="quote-preview-img" />
          ) : quote.text ? (
            <blockquote className="quote-fallback">
              <p>{quote.text}</p>
              {(quote.author || quote.dateLabel) && <footer>{[quote.author, quote.dateLabel].filter(Boolean).join(" · ")}</footer>}
            </blockquote>
          ) : null}
        </figure>
        <div className="quote-theme-toggle" role="group" aria-label="Card theme">
          {(["dark", "light"] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={theme === mode} onClick={() => { setTheme(mode); setStatus(""); setActionError(""); }}>
              {mode === "dark" ? "Dark" : "Light"}
            </button>
          ))}
        </div>
        <footer className="quote-footer">
          {error && <p className="quote-error" role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>}
          <div className="quote-actions">
            {quote.url && (
              <button type="button" className="quote-btn-ghost" onClick={() => void runCopyLink()} disabled={busy}>
                {status === "Link copied" ? <Check size={17} aria-hidden="true" /> : <Link2 size={17} aria-hidden="true" />}
                <span>{status === "Link copied" ? "Copied" : "Copy link"}</span>
              </button>
            )}
            <span className="quote-status" role="status" aria-live="polite">{status && status !== "Link copied" ? status : ""}</span>
            {activeCard?.nativeShare && (
              <button type="button" className="quote-btn-ghost" onClick={runDownload} disabled={busy}>
                <Download size={17} aria-hidden="true" /><span>Save</span>
              </button>
            )}
            <button
              type="button"
              className="quote-btn-primary"
              onClick={() => (activeCard?.nativeShare ? void runShare() : runDownload())}
              disabled={!activeCard || busy}
            >
              {activeCard?.nativeShare ? <Share2 size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
              <span>{activeCard?.nativeShare ? "Share" : "Save image"}</span>
            </button>
          </div>
        </footer>
      </div>
    </Dialog>
  );
}
