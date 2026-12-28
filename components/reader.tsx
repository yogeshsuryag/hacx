"use client";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, RotateCw } from "lucide-react";
import { api, prefetchDiscussion, read, saveLocal, stored, type BriefItemResponse } from "@/lib/client";
import { domain, plain, safeUrl, type Item } from "@/lib/hn";
import { rememberedStory } from "@/components/stories";
import { readingTime } from "@/lib/reading-time";
import type { ArticleData } from "@/lib/link-preview";
import { useApp } from "@/components/app-context";
import { CompareNotes } from "@/components/compare-notes";
import { ReaderHighlights } from "@/components/reader-highlights";
import { ReaderNarration } from "@/components/reader-narration";
import { SaveOfflineButton } from "@/components/offline-reading";
import { getOfflineArticle } from "@/lib/offline-reading";
import { takePendingHighlight } from "@/lib/pending-highlight";
import { jumpToHighlight } from "@/lib/reader-highlights";
import "./reader-tools.css";
import { ReaderNavigation } from "@/components/reader-navigation";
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
  open,
  active,
  onToggle,
  onClose,
  onChange,
}: {
  prefs: ReaderPrefs;
  open: boolean;
  active: boolean;
  onToggle: () => void;
  onClose: () => void;
  onChange: (next: ReaderPrefs) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const sizeIndex = READER_SIZES.indexOf(prefs.size);

  useEffect(() => {
    if (!open || !active) return;
    const behindDialog = () => !!document.querySelector("dialog[open]") && !wrapRef.current?.closest("dialog[open]");
    const onPointerDown = (event: PointerEvent) => {
      if (!behindDialog() && !wrapRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (behindDialog()) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        onClose();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, active, onClose]);

  const stepSize = (delta: -1 | 1, button: HTMLButtonElement) => {
    const nextIndex = sizeIndex + delta;
    const nextSize = READER_SIZES[nextIndex];
    if (!nextSize) return;
    const hitsEdge = nextIndex <= 0 || nextIndex >= READER_SIZES.length - 1;
    onChange({ ...prefs, size: nextSize });
    if (hitsEdge && document.activeElement === button) {
      requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    }
  };

  return (
    <div
      className="reader-aa-wrap"
      ref={wrapRef}
      onBlur={e => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="reader-aa-button"
        aria-label="Text settings"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        data-open={open || undefined}
        onClick={onToggle}
      >
        <span aria-hidden="true">Aa</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          tabIndex={-1}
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
              onClick={event => stepSize(-1, event.currentTarget)}
            >
              <span className="reader-aa-glyph-sm" aria-hidden="true">A</span>
            </button>
            <span
              className="reader-aa-value"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span aria-hidden="true">{SIZE_LABELS[prefs.size]}</span>
              <span className="sr-only">{`Text size ${SIZE_NAMES[prefs.size]}`}</span>
            </span>
            <button
              type="button"
              className="reader-aa-step"
              aria-label="Increase text size"
              disabled={sizeIndex >= READER_SIZES.length - 1}
              onClick={event => stepSize(1, event.currentTarget)}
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

// Keep the DOM nodes stable for selection, section links and text-size changes.
// Updating the innerHTML on every account or discussion refresh loses all three.
const ArticleBody = memo(function ArticleBody({ content }: { content: string }) {
  return <div className="reader-content" dangerouslySetInnerHTML={{ __html: content }} />;
});

function ArticleView({ id, active, item, onBack }: { id: number; active: boolean; item?: Item; onBack: () => void }) {
  const { user, notice } = useApp();
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [prefs, setPrefs] = useState(readReaderPrefs);
  const [openMenu, setOpenMenu] = useState<"contents" | "settings" | null>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const anchor = useRef<{ block: Element; fraction: number; gap: number } | null>(null);

  const toggleContents = useCallback(() => setOpenMenu(cur => cur === "contents" ? null : "contents"), []);
  const closeContents = useCallback(() => setOpenMenu(cur => cur === "contents" ? null : cur), []);
  const toggleSettings = () => {
    if (openMenu !== "settings") capturePassage();
    setOpenMenu(openMenu === "settings" ? null : "settings");
  };
  const closeSettings = useCallback(() => setOpenMenu(cur => cur === "settings" ? null : cur), []);
  const closeAllMenus = useCallback(() => setOpenMenu(null), []);

  if (!active && openMenu !== null) setOpenMenu(null);

  useEffect(() => {
    if (openMenu !== "settings") return;
    const clear = () => { anchor.current = null; };
    const keyboard = (e: KeyboardEvent) => {
      if (["PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp"].includes(e.key)) clear();
    };
    window.addEventListener("wheel", clear, { passive: true });
    window.addEventListener("touchmove", clear, { passive: true });
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("wheel", clear);
      window.removeEventListener("touchmove", clear);
      window.removeEventListener("keydown", keyboard);
      clear();
    };
  }, [openMenu]);

  // Keep the same passage under the toolbar when the text reflows.
  const capturePassage = () => {
    anchor.current = null;
    const top = headerRef.current?.getBoundingClientRect().bottom || 0;
    const blocks = articleRef.current?.querySelectorAll(".reader-content > *");
    const block = blocks && Array.from(blocks).find(el => el.getBoundingClientRect().bottom > top);
    if (block) {
      const rect = block.getBoundingClientRect();
      if (rect.top <= top && rect.height > 0) {
        anchor.current = { block, fraction: (top - rect.top) / rect.height, gap: 0 };
      } else if (window.scrollY > 0 && rect.top < window.innerHeight) {
        anchor.current = { block, fraction: 0, gap: rect.top - top };
      }
    }
  };
  const updatePrefs = (next: ReaderPrefs) => {
    // Moving focus inside the sticky settings panel can scroll the page.
    // Anchor to the text visible when the panel opened.
    if (!anchor.current) capturePassage();
    setPrefs(next);
    saveLocal(READER_PREFS_KEY, next);
  };
  useLayoutEffect(() => {
    const saved = anchor.current;
    if (!saved || !saved.block.isConnected) return;
    const rect = saved.block.getBoundingClientRect();
    const targetTop = headerRef.current?.getBoundingClientRect().bottom || 0;
    const delta = rect.top + saved.fraction * rect.height - saved.gap - targetTop;
    if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: "instant" });
  }, [prefs]);

  useEffect(() => {
    let current = true;
    async function load() {
      if (!navigator.onLine) {
        const saved = getOfflineArticle(id);
        if (saved) return saved;
      }
      try {
        return await api<Article>(`/api/reader?id=${id}`, undefined, attempt > 0);
      } catch (reason) {
        const saved = getOfflineArticle(id);
        if (saved) return saved;
        throw reason;
      }
    }
    void load().then(value => {
      if (current) setArticle(value);
    }).catch(reason => {
      if (current) setError(reason instanceof Error ? reason.message : "The article could not be loaded.");
    });
    return () => { current = false; };
  }, [id, attempt]);

  useEffect(() => {
    if (!article || !active) return;
    const frame = requestAnimationFrame(() => {
      const body = articleRef.current?.querySelector<HTMLElement>(".reader-content");
      if (!body) return;
      const passage = takePendingHighlight(id, user?.id);
      if (!passage) return;
      const found = jumpToHighlight(body, passage, headerRef.current?.getBoundingClientRect().bottom);
      if (found === "missing") notice("This passage has changed. Open Highlights to read your copy.");
    });
    return () => cancelAnimationFrame(frame);
  }, [active, article, id, notice, user?.id]);

  const title = article?.title || plain(item?.title);
  const source = safeUrl(article?.url || item?.url);
  const loading = !article && !error;
  return (
    <div className={`article-view${loading ? " article-loading" : ""}`} data-reader-size={prefs.size} data-reader-font={prefs.font}>
      <div className="article-toprow" ref={headerRef}>
        <button type="button" className="article-back" data-back aria-label="Back to post" onClick={onBack}>
          <ArrowLeft size={20} />
        </button>
        {article && (
          <ReaderNavigation
            id={id}
            length={article.content.length}
            active={active}
            article={articleRef}
            header={headerRef}
            open={openMenu === "contents"}
            onToggle={toggleContents}
            onClose={closeContents}
            onCloseAll={closeAllMenus}
          />
        )}
        {article && <>
          <ReaderNarration article={articleRef} active={active} />
          <SaveOfflineButton id={id} article={article} compact />
          <ReaderHighlights key={user?.id ?? "guest"} storyId={id} title={title} url={source || undefined}
            author={article.author} owner={user?.id} articleRef={articleRef} headerRef={headerRef} active={active} />
        </>}
        {article && (
          <ReaderTypeControl
            prefs={prefs}
            open={openMenu === "settings"}
            active={active}
            onToggle={toggleSettings}
            onClose={closeSettings}
            onChange={updatePrefs}
          />
        )}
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
        {article && <ArticleBody content={article.content} />}
        {article && item?.type === "story" && !item.dead && !item.deleted && <footer className="reader-end">
          <CompareNotes story={id} title={plain(item.title) || article.title} />
        </footer>}
      </article>
    </div>
  );
}

export function Reader({ id, active = true }: { id?: number; active?: boolean }) {
  const { goBack } = useApp();
  const valid = !!id && Number.isSafeInteger(id) && id > 0;
  const [item, setItem] = useState<Item | undefined>(() => valid ? rememberedStory(id as number) : undefined);
  useEffect(() => {
    if (!valid) return;
    prefetchDiscussion(id);
    let active = true;
    void read<BriefItemResponse>(`/api/hn?action=item&id=${id}&brief=1`).then(value => { if (active && value.item) setItem(value.item); }).catch(() => {});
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
      <ArticleView key={id} active={active} item={item?.id === id ? item : undefined} id={id} onBack={() => goBack({ screen: "post", id })} />
      <PostSheet key={`post-${id}`} id={id} item={item?.id === id ? item : undefined} sourceUrl={item?.id === id ? item.url : undefined} onBack={() => goBack({ screen: "home" })} />
    </section>
  );
}
