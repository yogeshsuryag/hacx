"use client";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Check, CloudOff, Download, Trash2 } from "lucide-react";
import {
  clearOfflineArticles, formatOfflineBytes, listOfflineArticles, OFFLINE_READING_EVENT,
  OFFLINE_READING_KEY, offlineStorageUsage, removeOfflineArticle, saveOfflineArticle, type OfflineArticle,
} from "@/lib/offline-reading";
import type { ArticleData } from "@/lib/link-preview";
import { readingTime } from "@/lib/reading-time";
import "./offline-reading.css";

const EMPTY_ARTICLES: OfflineArticle[] = [];
let cachedArticlesRaw: string | null | undefined;
let cachedArticles: OfflineArticle[] = EMPTY_ARTICLES;

function subscribeOfflineArticles(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === OFFLINE_READING_KEY) onStoreChange();
  };
  window.addEventListener(OFFLINE_READING_EVENT, onStoreChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(OFFLINE_READING_EVENT, onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getOfflineArticlesSnapshot(): OfflineArticle[] {
  let raw: string | null;
  try {
    raw = typeof localStorage !== "undefined" ? localStorage.getItem(OFFLINE_READING_KEY) : null;
  } catch {
    cachedArticlesRaw = undefined;
    cachedArticles = EMPTY_ARTICLES;
    return EMPTY_ARTICLES;
  }
  if (raw === cachedArticlesRaw) return cachedArticles;
  cachedArticlesRaw = raw;
  if (!raw) {
    cachedArticles = EMPTY_ARTICLES;
    return EMPTY_ARTICLES;
  }
  const next = listOfflineArticles();
  cachedArticles = next.length > 0 ? next : EMPTY_ARTICLES;
  return cachedArticles;
}

function getServerOfflineArticlesSnapshot(): OfflineArticle[] {
  return EMPTY_ARTICLES;
}

export function useOfflineArticles() {
  const articles = useSyncExternalStore(
    subscribeOfflineArticles,
    getOfflineArticlesSnapshot,
    getServerOfflineArticlesSnapshot,
  );
  const usage = useMemo(() => offlineStorageUsage(articles), [articles]);
  const save = useCallback((id: number, article: ArticleData) => saveOfflineArticle(id, article), []);
  const remove = useCallback((id: number) => removeOfflineArticle(id), []);
  const clear = useCallback(() => clearOfflineArticles(), []);
  return { articles, usage, save, remove, clear };
}

export function SaveOfflineButton({ id, article, compact = false }: { id: number; article?: ArticleData; compact?: boolean }) {
  const { articles, save, remove } = useOfflineArticles();
  const [errorState, setErrorState] = useState<{ id: number; saved: boolean; text: string } | null>(null);
  const [noticeState, setNoticeState] = useState<{ id: number; text: string } | null>(null);
  const saved = articles.some(entry => entry.id === id);
  const error = errorState && errorState.id === id && errorState.saved === saved ? errorState.text : "";
  const notice = noticeState && noticeState.id === id ? noticeState.text : "";

  const toggle = () => {
    setErrorState(null);
    setNoticeState(null);
    if (saved) {
      if (!remove(id)) setErrorState({ id, saved, text: "Could not remove offline copy." });
      return;
    }
    if (!article) return;
    const result = save(id, article);
    if (!result.ok) { setErrorState({ id, saved, text: result.error }); return; }
    if (result.evicted.length > 0) setNoticeState({ id, text: `Removed ${result.evicted.length} oldest` });
  };

  return (
    <div className="offline-save-wrap">
      <button type="button" className={`offline-save-btn${saved ? " is-saved" : ""}${compact ? " is-compact" : ""}`}
        aria-label={saved ? "Remove offline copy" : "Save article offline"} disabled={!article && !saved} onClick={toggle}>
        {saved ? <Check size={18} aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
        {!compact && <span>{saved ? "Saved offline" : "Save offline"}</span>}
      </button>
      {error && <span className="offline-save-error" role="alert">{error}</span>}
      {!error && notice && <span className="offline-save-status" role="status">{notice}</span>}
    </div>
  );
}

export function OfflineReadingQueue({ onOpen }: { onOpen?: (entry: OfflineArticle) => void }) {
  const { articles, usage, remove, clear } = useOfflineArticles();
  const [error, setError] = useState("");
  const onClear = () => {
    setError(clear() ? "" : "Could not clear offline articles.");
  };
  const onRemove = (id: number) => {
    setError(remove(id) ? "" : "Could not remove offline copy.");
  };
  return (
    <section className="offline-queue" aria-label="Offline reading">
      <header className="offline-queue-head">
        <h2>Offline</h2>
        <span className="offline-queue-meta">{`${usage.count} / ${usage.maxCount} · ${formatOfflineBytes(usage.bytes)}`}</span>
        {articles.length > 0 && <button type="button" className="offline-clear" aria-label="Clear offline reading" onClick={onClear}>Clear</button>}
      </header>
      {error && <div className="offline-queue-error" role="alert">{error}</div>}
      {!articles.length ? (
        <div className="offline-empty"><div className="empty-icon"><CloudOff size={24} aria-hidden="true" /></div><h2>No saved articles</h2><p className="empty-description">Save articles from the reader to read them offline.</p></div>
      ) : (
        <ul className="offline-list">
          {articles.map(entry => {
            const meta = [entry.site, readingTime(entry.words), formatOfflineBytes(entry.bytes)].filter(Boolean).join(" · ");
            const body = <><span className="offline-title">{entry.title}</span><span className="offline-meta">{meta}</span></>;
            return (
              <li key={entry.id} className="offline-row">
                {onOpen
                  ? <button type="button" className="offline-open" onClick={() => onOpen(entry)}>{body}</button>
                  : <a className="offline-open" href={`/feed?article=${entry.id}`}>{body}</a>}
                <button type="button" className="offline-remove" aria-label={`Remove ${entry.title} from offline reading`} onClick={() => onRemove(entry.id)}>
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
