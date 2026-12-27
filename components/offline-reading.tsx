"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CloudOff, Download, Trash2 } from "lucide-react";
import {
  clearOfflineArticles, formatOfflineBytes, listOfflineArticles, OFFLINE_READING_EVENT,
  OFFLINE_READING_KEY, offlineStorageUsage, removeOfflineArticle, saveOfflineArticle, type OfflineArticle,
} from "@/lib/offline-reading";
import type { ArticleData } from "@/lib/link-preview";
import { readingTime } from "@/lib/reading-time";
import "./offline-reading.css";

export function useOfflineArticles() {
  const [articles, setArticles] = useState<OfflineArticle[]>([]);
  const refresh = useCallback(() => setArticles(listOfflineArticles()), []);
  useEffect(() => {
    refresh();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === OFFLINE_READING_KEY) refresh(); };
    window.addEventListener(OFFLINE_READING_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(OFFLINE_READING_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);
  const usage = useMemo(() => offlineStorageUsage(articles), [articles]);
  const save = useCallback((id: number, article: ArticleData) => saveOfflineArticle(id, article), []);
  const remove = useCallback((id: number) => removeOfflineArticle(id), []);
  const clear = useCallback(() => clearOfflineArticles(), []);
  return { articles, usage, save, remove, clear };
}

export function SaveOfflineButton({ id, article, compact = false }: { id: number; article?: ArticleData; compact?: boolean }) {
  const { articles, save, remove } = useOfflineArticles();
  const [error, setError] = useState("");
  const saved = articles.some(entry => entry.id === id);
  useEffect(() => { setError(""); }, [id, saved]);

  const toggle = () => {
    setError("");
    if (saved) { remove(id); return; }
    if (!article) return;
    const result = save(id, article);
    if (!result.ok) setError(result.error);
  };

  return (
    <div className="offline-save-wrap">
      <button type="button" className={`offline-save-btn${saved ? " is-saved" : ""}${compact ? " is-compact" : ""}`}
        aria-label={saved ? "Remove offline copy" : "Save article offline"} disabled={!article && !saved} onClick={toggle}>
        {saved ? <Check size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
        {!compact && <span>{saved ? "Saved offline" : "Save offline"}</span>}
      </button>
      {error && <span className="offline-save-error" role="alert">{error}</span>}
    </div>
  );
}

export function OfflineReadingQueue({ onOpen }: { onOpen?: (entry: OfflineArticle) => void }) {
  const { articles, usage, remove, clear } = useOfflineArticles();
  return (
    <section className="offline-queue" aria-label="Offline reading">
      <header className="offline-queue-head">
        <h2>Offline</h2>
        <span className="offline-queue-meta">{`${usage.count} / ${usage.maxCount} · ${formatOfflineBytes(usage.bytes)}`}</span>
        {articles.length > 0 && <button type="button" className="offline-clear" onClick={clear}>Clear</button>}
      </header>
      {!articles.length ? (
        <div className="offline-empty"><CloudOff size={20} aria-hidden="true" /><span>No saved articles</span></div>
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
                <button type="button" className="offline-remove" aria-label={`Remove ${entry.title} from offline reading`} onClick={() => remove(entry.id)}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
