"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowBigUp, ArrowLeft, Bookmark, ExternalLink, MessageCircle, MoreVertical, Share, UserPlus } from "lucide-react";
import { api, read } from "@/lib/client";
import type { Item } from "@/lib/hn";
import type { ArticleData } from "@/lib/link-preview";
import { useApp } from "@/components/app-context";
import { Avatar } from "@/components/common";

export type Article = ArticleData;

const shortDate = (time?: number) => time ? new Date(time * 1000).toLocaleDateString("en", { month: "short", day: "numeric" }) : "";

/** X article author row (x-article2): avatar 40, name, then "@handle · date". */
function Byline({ article, time }: { article: Article; time?: number }) {
  const name = article.author || article.site;
  const date = shortDate(time);
  return <div className="article-byline">
    <Avatar name={article.site} size={40} />
    <span className="article-byline-text"><strong>{name}</strong><span>@{article.site}{date && <> · {date}</>}</span></span>
  </div>;
}

/** X Follow pill: white, person-plus icon; "Following" once followed. */
export function FollowPill({ name }: { name: string }) {
  const { saved, follow } = useApp();
  const on = saved.some(s => s.kind === "follow" && s.target === name);
  return <button className={`x-follow${on ? " is-on" : ""}`} aria-pressed={on} aria-label={on ? `Unfollow ${name}` : `Follow ${name}`} onClick={() => follow(name)}>
    {!on && <UserPlus size={17} strokeWidth={2.25} aria-hidden="true" />}{on ? "Following" : "Follow"}
  </button>;
}

/**
 * Round 19b: the native X-style Article view (x-vid-a). A plain top row with
 * the back arrow (no cover banner), a big title,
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
  const [time, setTime] = useState<number>();
  const callbacks = useRef({ onSource, onError });
  callbacks.current = { onSource, onError };
  useEffect(() => {
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}`).then(value => {
      if (active && value.item?.time) setTime(value.item.time);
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
  // No cover banner (t138u). X (x-article2): a floating round back arrow over a
  // top fade, then the title, the author row and the body.
  return <div className="article-view">
    {back && <div className="article-toprow">{back}</div>}
    <article className="reader-article">
      <h1>{article.title}</h1>
      <Byline article={article} time={time} />
      <div className="reader-content" dangerouslySetInnerHTML={{ __html: article.content }} />
      <Byline article={article} time={time} />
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
  const by = item?.by || "";
  const openPost = () => nav({ screen: "post", id });
  // X's bottom sheet: a grab handle (swipe up or tap opens the post), the
  // poster's row with a Follow pill, then the engagement counts.
  const swipe = useRef<number | null>(null);
  return <section className="reader-screen x-article" aria-label="Article">
    <ArticleView id={id} onBack={() => goBack({ screen: "post", id })} backLabel="Back to post" />
    <nav className="article-bar" aria-label="Article actions"
      onPointerDown={e => { swipe.current = e.clientY; }}
      onPointerMove={e => { if (swipe.current !== null && swipe.current - e.clientY > 40) { swipe.current = null; openPost(); } }}
      onPointerUp={e => { if (swipe.current !== null && swipe.current - e.clientY > 40) openPost(); swipe.current = null; }}
      onPointerCancel={() => { swipe.current = null; }}>
      <button className="article-bar-handle" aria-label="Open post" onClick={openPost}><span /></button>
      <div className="article-bar-author">
        <Avatar name={by || "hn"} size={48} />
        <span className="article-byline-text"><strong>{by}</strong><span>{by && `@${by}`}</span></span>
        {by && <FollowPill name={by} />}
        <a className="article-bar-more" href={item?.url || `https://news.ycombinator.com/item?id=${id}`} target="_blank" rel="noopener noreferrer" aria-label="Open original"><MoreVertical size={18} /></a>
      </div>
      <div className="article-bar-actions">
      <BarButton label="Replies" onClick={openPost}><MessageCircle size={19} /><span>{item?.descendants ?? 0}</span></BarButton>
      <BarButton label={liked ? "Remove upvote" : "Upvote"} active={liked} onClick={() => { if (item) void vote(item, liked); }}><ArrowBigUp size={20} /><span>{score}</span></BarButton>
      <BarButton label={isSaved ? "Remove bookmark" : "Bookmark"} active={isSaved} onClick={() => { if (item) bookmark(item); }}><Bookmark size={19} /></BarButton>
      <BarButton label="Share" onClick={() => void share()}><Share size={19} /></BarButton>
      </div>
    </nav>
  </section>;
}
