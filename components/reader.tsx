"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowBigUp, ArrowLeft, Bookmark, ExternalLink, MessageCircle, Share } from "lucide-react";
import { api, read } from "@/lib/client";
import type { Item } from "@/lib/hn";
import type { ArticleData } from "@/lib/link-preview";
import { useApp } from "@/components/app-context";
import { Avatar } from "@/components/common";

export type Article = ArticleData;

function Byline({ article }: { article: Article }) {
  const name = article.author || article.site;
  return <div className="article-byline">
    <Avatar name={article.site} size={40} />
    <span className="article-byline-text"><strong>{name}</strong><span>@{article.site}</span></span>
    <a className="article-visit" href={article.url} target="_blank" rel="noopener noreferrer">Visit</a>
  </div>;
}

/**
 * Round 19b: the native X-style Article view (x-vid-a). No top bar: a
 * full-width cover at the very top with the back arrow overlaid, a big title,
 * an author/site row, the sanitized body, and the row again at the end. The
 * Reader screen adds the sticky engagement bar; the in-app browser's reader
 * toggle renders the same view inside its sheet.
 */
export function ArticleView({
  id,
  onSource,
  onError,
  onBack,
  backLabel = "Back",
}: {
  id: number;
  onSource?: (url: string) => void;
  onError?: (message: string) => void;
  onBack?: () => void;
  backLabel?: string;
}) {
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [source, setSource] = useState("");
  const [coverFailed, setCoverFailed] = useState(false);
  const callbacks = useRef({ onSource, onError });
  callbacks.current = { onSource, onError };
  useEffect(() => {
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}`).then(value => {
      if (active && value.item?.url) {
        setSource(value.item.url);
        callbacks.current.onSource?.(value.item.url);
      }
    }).catch(() => {});
    void api<Article>(`/api/reader?id=${id}`).then(value => {
      if (active) {
        setArticle(value);
        setSource(value.url);
        callbacks.current.onSource?.(value.url);
      }
    }).catch(reason => {
      const message = reason instanceof Error ? reason.message : "The article could not be loaded.";
      if (active) {
        setError(message);
        callbacks.current.onError?.(message);
      }
    });
    return () => { active = false; };
  }, [id]);
  const back = onBack ? <button className="article-back" data-back aria-label={backLabel} onClick={onBack}><ArrowLeft size={20} /></button> : null;
  const fallback = article?.url || source;
  if (error) return <div className="article-view">
    {back}
    <div className="reader-error" role="alert"><p>{error}</p><a href={fallback || `https://news.ycombinator.com/item?id=${id}`} target="_blank" rel="noopener noreferrer">Open source link <ExternalLink size={15} /></a></div>
  </div>;
  if (!article) return <div className="article-view article-loading" aria-label="Loading article">
    {back}
    <span className="hacx-feed-spinner" aria-hidden="true" />
  </div>;
  const cover = article.image && !coverFailed;
  return <div className={`article-view${cover ? " has-cover" : ""}`}>
    {cover ? <div className="article-cover">
      <img src={article.image} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setCoverFailed(true)} />
      {back}
    </div> : back}
    <article className="reader-article">
      <h1>{article.title}</h1>
      <Byline article={article} />
      <div className="reader-content" dangerouslySetInnerHTML={{ __html: article.content }} />
      <Byline article={article} />
    </article>
  </div>;
}

function BarButton({ label, onClick, children, active }: { label: string; onClick: () => void; children: ReactNode; active?: boolean }) {
  return <button className={`article-bar-button${active ? " is-active" : ""}`} aria-label={label} aria-pressed={active} onClick={onClick}>{children}</button>;
}

export function Reader({ id }: { id: number }) {
  const { goBack, nav, saved, bookmark, vote, votes, notice } = useApp();
  const [item, setItem] = useState<Item>();
  useEffect(() => {
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}`).then(value => { if (active && value.item) setItem(value.item); }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  const isSaved = saved.some(s => s.kind === "bookmark" && s.target === String(id));
  const liked = !!votes[id]?.liked;
  const score = votes[id]?.score ?? item?.score ?? 0;
  const share = async () => {
    const url = item?.url || `https://news.ycombinator.com/item?id=${id}`;
    try {
      if (navigator.share) await navigator.share({ title: item?.title, url });
      else { await navigator.clipboard.writeText(url); notice("Link copied"); }
    } catch { /* A dismissed share sheet is not an error. */ }
  };
  return <section className="reader-screen x-article" aria-label="Article">
    <ArticleView id={id} onBack={() => goBack({ screen: "post", id })} backLabel="Back to post" />
    <nav className="article-bar" aria-label="Article actions">
      <BarButton label="Replies" onClick={() => nav({ screen: "post", id })}><MessageCircle size={19} /><span>{item?.descendants ?? 0}</span></BarButton>
      <BarButton label={liked ? "Remove upvote" : "Upvote"} active={liked} onClick={() => { if (item) void vote(item, liked); }}><ArrowBigUp size={20} /><span>{score}</span></BarButton>
      <BarButton label={isSaved ? "Remove bookmark" : "Bookmark"} active={isSaved} onClick={() => { if (item) bookmark(item); }}><Bookmark size={19} /></BarButton>
      <BarButton label="Share" onClick={() => void share()}><Share size={19} /></BarButton>
    </nav>
  </section>;
}
