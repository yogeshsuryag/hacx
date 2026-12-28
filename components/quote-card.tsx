"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CircleAlert, Download, Link2, Share2 } from "lucide-react";
import { Dialog } from "@/components/common";
import {
  copyQuoteLink, downloadQuoteBlob, normalizeQuote, pickSharePayload,
  quoteCardAltText, quoteCardFilename, quoteCardToBlob, renderQuoteCardCanvas,
  shareQuoteCard, type QuoteCardInput, type QuoteCardTheme,
} from "@/lib/quote-card";
import "./quote-card.css";

export interface QuoteCardProps extends Omit<QuoteCardInput, "theme"> {
  initialTheme?: QuoteCardTheme;
  onClose: () => void;
}
type RenderedCard = {
  url: string; blob: Blob; width: number; height: number;
  theme: QuoteCardTheme; nativeShare: boolean;
};

function defaultTheme(): QuoteCardTheme {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.dataset.theme;
    if (attr === "light" || attr === "dark") return attr;
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) return "light";
  return "dark";
}

export function QuoteCard({ text, author, sourceTitle, url, timestamp, initialTheme, onClose }: QuoteCardProps) {
  const [theme, setTheme] = useState<QuoteCardTheme>(() => initialTheme ?? defaultTheme());
  const [card, setCard] = useState<RenderedCard | null>(null);
  const [renderError, setRenderError] = useState("");
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const activeUrlRef = useRef("");
  const mountedRef = useRef(true);
  const restoreFocusRef = useRef<{ captured: boolean; el: HTMLElement | null }>({ captured: false, el: null });
  if (!restoreFocusRef.current.captured && typeof document !== "undefined") {
    const active = document.activeElement;
    restoreFocusRef.current = {
      captured: true,
      el: active instanceof HTMLElement && active !== document.body ? active : null,
    };
  }

  const quote = useMemo(
    () => normalizeQuote({ text, author, sourceTitle, url, timestamp, theme }),
    [text, author, sourceTitle, url, timestamp, theme],
  );
  const altText = useMemo(() => quoteCardAltText(quote), [quote]);
  const emptyError = quote.text ? "" : "Select text to create a quote image.";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (activeUrlRef.current) { URL.revokeObjectURL(activeUrlRef.current); activeUrlRef.current = ""; }
      const target = restoreFocusRef.current.el;
      if (target && target.isConnected && typeof target.focus === "function") {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (!quote.text) {
      const prevUrl = activeUrlRef.current;
      activeUrlRef.current = "";
      setCard(null);
      setRenderError("");
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await document.fonts?.ready?.catch(() => undefined);
        if (cancelled) return;
        const canvas = renderQuoteCardCanvas(quote);
        const blob = await quoteCardToBlob(canvas);
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        const prevUrl = activeUrlRef.current;
        activeUrlRef.current = nextUrl;
        let nativeShare = false;
        try {
          nativeShare = typeof File !== "undefined" && !!pickSharePayload(quote, new File([blob], quoteCardFilename(quote), { type: "image/png" }));
        } catch { nativeShare = false; }
        setRenderError("");
        setCard({ url: nextUrl, blob, width: canvas.width, height: canvas.height, theme: quote.theme, nativeShare });
        if (prevUrl) URL.revokeObjectURL(prevUrl);
      } catch (err) {
        if (!cancelled) {
          const prevUrl = activeUrlRef.current;
          activeUrlRef.current = "";
          setCard(null);
          if (prevUrl) URL.revokeObjectURL(prevUrl);
          setRenderError(err instanceof Error ? err.message : "Couldn’t create quote image.");
        }
      }
    })();
    return () => { cancelled = true; };
  }, [quote]);

  async function runShare() {
    if (!card || busy) return;
    setBusy(true); setActionError(""); setStatus("");
    try {
      const result = await shareQuoteCard(quote, card.blob);
      if (!mountedRef.current) return;
      if (result === "shared") setStatus("Shared");
      else if (result === "downloaded") setStatus("Saved");
    } catch (err) {
      if (mountedRef.current) setActionError(err instanceof Error ? err.message : "Couldn’t share quote image.");
    } finally {
      if (mountedRef.current) setBusy(false);
    }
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
    try {
      await copyQuoteLink(quote.url);
      if (mountedRef.current) setStatus("Link copied");
    } catch (err) {
      if (mountedRef.current) setActionError(err instanceof Error ? err.message : "Couldn’t copy link.");
    }
  }

  const activeCard = quote.text ? card : null;
  const isRendering = !!quote.text && !renderError && (!activeCard || activeCard.theme !== theme);
  const error = emptyError || renderError || actionError;
  const fallbackMeta = [quote.author, quote.dateLabel].filter(Boolean).join(" · ");

  return (
    <Dialog close={onClose} className="quote-dialog" label="Share quote">
      <div className="quote-sheet">
        <header className="quote-header"><h2>Share quote</h2></header>
        <figure className="quote-stage" aria-label="Quote image preview" aria-busy={isRendering}>
          {activeCard ? (
            <img src={activeCard.url} alt={altText} width={activeCard.width} height={activeCard.height} className="quote-preview-img" data-theme={activeCard.theme} />
          ) : quote.text ? (
            <blockquote className="quote-fallback">
              <p>{quote.text}</p>
              {(fallbackMeta || quote.sourceTitle || quote.linkLabel) && (
                <footer>
                  {fallbackMeta && <strong>{fallbackMeta}</strong>}
                  {quote.sourceTitle && <span>{quote.sourceTitle}</span>}
                  {quote.linkLabel && <span className="quote-fallback-link">{quote.linkLabel}</span>}
                </footer>
              )}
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
              <button type="button" className="quote-btn-ghost" onClick={() => void runCopyLink()} disabled={busy} aria-label={status === "Link copied" ? "Copied link" : "Copy link"}>
                {status === "Link copied" ? <Check size={17} aria-hidden="true" /> : <Link2 size={17} aria-hidden="true" />}
                <span>{status === "Link copied" ? "Copied" : "Copy link"}</span>
              </button>
            )}
            <span className={`quote-status${!status || status === "Link copied" ? " sr-only" : ""}`} role="status" aria-live="polite">{status}</span>
            <div className="quote-actions-primary">
              {activeCard?.nativeShare && (
                <button type="button" className="quote-btn-ghost" onClick={runDownload} disabled={busy || isRendering} aria-label="Save quote image">
                  <Download size={17} aria-hidden="true" /><span>Save</span>
                </button>
              )}
              <button
                type="button"
                className="quote-btn-primary"
                onClick={() => (activeCard?.nativeShare ? void runShare() : runDownload())}
                disabled={!activeCard || busy || isRendering}
                aria-label={activeCard?.nativeShare ? "Share quote image" : "Save quote image"}
              >
                {activeCard?.nativeShare ? <Share2 size={17} aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
                <span>{activeCard?.nativeShare ? "Share" : "Save image"}</span>
              </button>
            </div>
          </div>
        </footer>
      </div>
    </Dialog>
  );
}
