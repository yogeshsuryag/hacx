"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, RotateCw } from "lucide-react";
import { api, prefetchDiscussion, read, saveLocal, stored } from "@/lib/client";
import { domain, plain, safeUrl, type Item } from "@/lib/hn";
import { rememberedStory } from "@/components/stories";
import { readingTime } from "@/lib/reading-time";
import type { ArticleData } from "@/lib/link-preview";
import { useApp } from "@/components/app-context";
import { CompareNotes } from "@/components/compare-notes";
import { PostSheet } from "@/components/post-sheet";
export { ArticleBar, FollowPill } from "@/components/article-bar";

export type Article = ArticleData;

type ReaderSize = "sm" | "md" | "lg" | "xl";
type ReaderFont = "sans" | "serif";
type ReaderPrefs = { size: ReaderSize; font: ReaderFont };

const READER_PREFS_KEY = "hacx-reader-prefs";
const READER_SIZES: readonly ReaderSize[] = ["sm", "md", "lg", "xl"];
const SIZE_LABELS: Record<ReaderSize, string> = { sm: "S", md: "M", lg: "L", xl: "XL" };
const SIZE_NAMES: Record<ReaderSize, string> = { sm: "Small", md: "Default", lg: "Large", xl: "Extra large" };
const DEFAULT_PREFS: ReaderPrefs = { size: "md", font: "sans" };

function readReaderPrefs(): ReaderPrefs {
  const raw = stored<Partial<ReaderPrefs> | null>(READER_PREFS_KEY, null);
  if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
  return {
    size: READER_SIZES.includes(raw.size as ReaderSize) ? (raw.size as ReaderSize) : DEFAULT_PREFS.size,
    font: raw.font === "serif" ? "serif" : "sans",
  };
}

function realAuthor(author?: string, host?: string) {
  const value = (author || "").trim();
  if (!value || /^https?:\/\//i.test(value)) return "";
  if (host) {
    const lower = value.toLowerCase();
    const h = host.toLowerCase();
    if (lower === h || lower === `@${h}`) return "";
  }
  return value;
}

/** Real article byline: extracted author (if any) and source link. Never uses HN submitter or submission date. */
function Byline({ author, url, site, words }: Partial<Article>) {
  const href = safeUrl(url);
  const host = (site || (href ? domain(href) : "")).trim();
  const name = realAuthor(author, host);
  if (!name && !href) return null;
  return (
    <div className="reader-byline">
      {name && <span className="reader-author">{name}</span>}
      {name && href && <span className="reader-byline-sep" aria-hidden="true">·</span>}
      {href && (
        <a className="reader-source-link" href={href} target="_blank" rel="noopener noreferrer">
          <span>{host || domain(href)}</span>
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      )}
      {readingTime(words) && <span className="reader-duration">{readingTime(words)}</span>}
    </div>
  );
}

function ReaderTypeControl({
  prefs,
  onChange,
}: {
  prefs: ReaderPrefs;
  onChange: (next: ReaderPrefs) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const sizeIndex = READER_SIZES.indexOf(prefs.size);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const stepSize = (delta: -1 | 1) => {
    const nextSize = READER_SIZES[sizeIndex + delta];
    if (nextSize) onChange({ ...prefs, size: nextSize });
  };

  return (
    <div className="reader-aa-wrap" ref={wrapRef} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button
        ref={triggerRef}
        type="button"
        className="reader-aa-button"
        aria-label="Text settings"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        data-open={open || undefined}
        onClick={() => setOpen(value => !value)}
      >
        <span aria-hidden="true">Aa</span>
      </button>
      {open && (
        <div
          id={panelId}
          className="reader-aa-popover"
          role="dialog"
          aria-label="Text settings"
        >
          <div className="reader-aa-sizes" role="group" aria-label="Text size">
            <button
              type="button"
              className="reader-aa-step"
              aria-label="Decrease text size"
              disabled={sizeIndex <= 0}
              onClick={() => stepSize(-1)}
            >
              <span className="reader-aa-glyph-sm" aria-hidden="true">A</span>
            </button>
            <span
              className="reader-aa-value"
              aria-live="polite"
              aria-label={`Text size ${SIZE_NAMES[prefs.size]}`}
            >
              {SIZE_LABELS[prefs.size]}
            </span>
            <button
              type="button"
              className="reader-aa-step"
              aria-label="Increase text size"
              disabled={sizeIndex >= READER_SIZES.length - 1}
              onClick={() => stepSize(1)}
            >
              <span className="reader-aa-glyph-lg" aria-hidden="true">A</span>
            </button>
          </div>
          <div className="reader-aa-fonts" role="group" aria-label="Typeface">
            <button
              type="button"
              className="reader-aa-font reader-aa-font-sans"
              aria-pressed={prefs.font === "sans"}
              onClick={() => onChange({ ...prefs, font: "sans" })}
            >
              Sans
            </button>
            <button
              type="button"
              className="reader-aa-font reader-aa-font-serif"
              aria-pressed={prefs.font === "serif"}
              onClick={() => onChange({ ...prefs, font: "serif" })}
            >
              Serif
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ArticleView({ id, item, onBack }: { id: number; item?: Item; onBack: () => void }) {
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [prefs, setPrefs] = useState(readReaderPrefs);
  const headerRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const anchor = useRef<{ block: Element; offset: number } | null>(null);

  // Keep the same passage under the toolbar when the text reflows.
  const updatePrefs = (next: ReaderPrefs) => {
    const top = headerRef.current?.getBoundingClientRect().bottom || 0;
    const blocks = articleRef.current?.querySelectorAll(".reader-content > *");
    const block = blocks && Array.from(blocks).find(el => el.getBoundingClientRect().bottom > top);
    if (block && block.getBoundingClientRect().top <= top) {
      const rect = block.getBoundingClientRect();
      anchor.current = { block, offset: (top - rect.top) / rect.height };
    }
    setPrefs(next);
    saveLocal(READER_PREFS_KEY, next);
  };
  useLayoutEffect(() => {
    const saved = anchor.current;
    if (!saved) return;
    anchor.current = null;
    const rect = saved.block.getBoundingClientRect();
    window.scrollBy({ top: rect.top + saved.offset * rect.height - (headerRef.current?.getBoundingClientRect().bottom || 0), behavior: "instant" });
  }, [prefs]);

  useEffect(() => {
    let active = true;
    void api<Article>(`/api/reader?id=${id}`, undefined, attempt > 0).then(value => {
      if (active) setArticle(value);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : "The article could not be loaded.");
    });
    return () => { active = false; };
  }, [id, attempt]);

  useEffect(() => {
    const bar = progressRef.current;
    const el = articleRef.current;
    const track = bar?.parentElement;
    if (!article || !el || !bar || !track) {
      if (bar) bar.style.transform = "scaleX(0)";
      if (track) track.style.opacity = "0";
      return;
    }
    let raf = 0;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const headerH = headerRef.current?.getBoundingClientRect().height || 56;
      const sheet = el.closest(".x-article")?.querySelector(".post-sheet");
      const visible = Math.max(0, (sheet?.getBoundingClientRect().top ?? window.innerHeight) - headerH);
      const total = rect.height - visible;
      if (total <= 0) {
        bar.style.transform = "scaleX(0)";
        track.style.opacity = "0";
        return;
      }
      const value = Math.min(1, Math.max(0, (headerH - rect.top) / total));
      bar.style.transform = `scaleX(${value.toFixed(4)})`;
      track.style.opacity = value > 0.002 ? "1" : "0";
    };
    const schedule = () => {
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          update();
        });
      }
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(el);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [article, id, prefs.size, prefs.font]);

  const title = article?.title || plain(item?.title);
  const source = safeUrl(article?.url || item?.url);
  const loading = !article && !error;
  return (
    <div className={`article-view${loading ? " article-loading" : ""}`} data-reader-size={prefs.size} data-reader-font={prefs.font}>
      <div className="article-toprow" ref={headerRef}>
        <button type="button" className="article-back" data-back aria-label="Back to post" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        {!error && <ReaderTypeControl prefs={prefs} onChange={updatePrefs} />}
        <div className="reader-progress" aria-hidden="true"><span ref={progressRef} /></div>
      </div>
      <article className="reader-article" ref={articleRef}>
        {title && <h1>{title}</h1>}
        {source && !error && <Byline author={article?.author} url={source} site={article?.site} words={article?.words} />}
        {error && <div className="reader-error reader-error-inline" role="alert">
          <p>{error}</p>
          <div className="reader-error-actions">
            <button type="button" className="reader-retry" onClick={() => { setError(""); setAttempt(n => n + 1); }}>
              <RotateCw size={15} aria-hidden="true" />Retry
            </button>
            <a className="reader-source-action" href={source || `https://news.ycombinator.com/item?id=${id}`} target="_blank" rel="noopener noreferrer">
              {source ? "Open source" : "Open on HN"}<ExternalLink size={15} aria-hidden="true" />
            </a>
          </div>
        </div>}
        {loading && <div className="article-skeleton" role="status" aria-label="Loading article">
          {!title && <b className="x-sk-line x-sk-line-title" aria-hidden="true" />}
          {!source && <div className="x-sk-meta" aria-hidden="true"><b className="x-sk-name" /><b className="x-sk-time" /></div>}
          {[0, 1, 2, 3, 4].map(i => <b key={i} className={`x-sk-line${i === 2 || i === 4 ? " x-sk-line-short" : ""}`} aria-hidden="true" />)}
        </div>}
        {article && <div className="reader-content" dangerouslySetInnerHTML={{ __html: article.content }} />}
        {article && item?.type === "story" && !item.dead && !item.deleted && <footer className="reader-end">
          <CompareNotes story={id} title={plain(item.title) || article.title} />
        </footer>}
      </article>
    </div>
  );
}

export function Reader({ id }: { id?: number }) {
  const { goBack } = useApp();
  const valid = !!id && Number.isSafeInteger(id) && id > 0;
  const [item, setItem] = useState<Item | undefined>(() => valid ? rememberedStory(id as number) : undefined);
  useEffect(() => {
    if (!valid) return;
    prefetchDiscussion(id);
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}&brief=1`).then(value => { if (active && value.item) setItem(value.item); }).catch(() => {});
    return () => { active = false; };
  }, [id, valid]);
  if (!valid) {
    return (
      <section className="reader-screen x-article" aria-label="Article">
        <div className="article-view">
          <div className="article-toprow">
            <button type="button" className="article-back" data-back aria-label="Back" onClick={() => goBack({ screen: "home" })}>
              <ArrowLeft size={20} />
            </button>
          </div>
          <div className="reader-error" role="alert"><p>This article could not be found.</p></div>
        </div>
      </section>
    );
  }
  return (
    <section className="reader-screen x-article" aria-label="Article">
      <ArticleView key={id} item={item?.id === id ? item : undefined} id={id} onBack={() => goBack({ screen: "post", id })} />
      <PostSheet key={id} id={id} item={item?.id === id ? item : undefined} sourceUrl={item?.id === id ? item.url : undefined} onBack={() => goBack({ screen: "home" })} />
    </section>
  );
}
