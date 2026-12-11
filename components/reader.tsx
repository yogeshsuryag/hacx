"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { api, prefetchDiscussion, read } from "@/lib/client";
import { domain, plain, type Item } from "@/lib/hn";
import { rememberedStory } from "@/components/stories";
import type { ArticleData } from "@/lib/link-preview";
import { useApp } from "@/components/app-context";
import { PostSheet } from "@/components/post-sheet";
export { ArticleBar, FollowPill } from "@/components/article-bar";
import { Avatar } from "@/components/common";

export type Article = ArticleData;

const shortDate = (time?: number) => time ? new Date(time * 1000).toLocaleDateString("en", { month: "short", day: "numeric" }) : "";

/** X article author row (x-article2): avatar 40, name, then "@handle · date". */
function Byline({ article, time }: { article: Article; time?: number }) {
  const name = article.author || article.site;
  const date = shortDate(time);
  return <div className="article-byline">
    <Avatar name={article.site} size={40} user={false} />
    <span className="article-byline-text"><strong>{name}</strong><span>@{article.site}{date && <> · {date}</>}</span></span>
  </div>;
}

/**
 * Round 19b: the native X-style Article view (x-vid-a). A plain top row with
 * the back arrow (no cover banner), a big title,
 * an author/site row, the sanitized body, and the row again at the end. The
 * Reader screen adds the sticky engagement bar; the in-app browser reuses
 * the same bottom bar so both surfaces stay unified.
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
  const known = rememberedStory(id);
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [source, setSource] = useState(known?.url || "");
  const [time, setTime] = useState<number | undefined>(known?.time);
  const callbacks = useRef({ onSource, onError });
  callbacks.current = { onSource, onError };
  useEffect(() => {
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}&brief=1`).then(value => {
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
  if (!article) {
    const bodySkeleton = <>
      <b className="x-sk-line" aria-hidden="true" />
      <b className="x-sk-line" aria-hidden="true" />
      <b className="x-sk-line x-sk-line-short" aria-hidden="true" />
      <b className="x-sk-line" aria-hidden="true" />
      <b className="x-sk-line x-sk-line-short" aria-hidden="true" />
    </>;
    if (!known?.title) return <div className="article-view article-loading" aria-label="Loading article">
      {back}
      <div className="article-skeleton" role="status">
        <b className="x-sk-line x-sk-line-title" aria-hidden="true" />
        <div className="x-sk-meta" aria-hidden="true"><b className="x-sk-name" /><b className="x-sk-time" /></div>
        {bodySkeleton}
      </div>
    </div>;
    const preview: Article = {
      title: plain(known.title),
      author: known.by || "",
      content: "",
      url: known.url || "",
      site: domain(known.url) || "news.ycombinator.com",
    };
    return <div className="article-view article-loading" aria-label="Loading article">
      {back && <div className="article-toprow">{back}</div>}
      <article className="reader-article">
        <h1>{preview.title}</h1>
        <Byline article={preview} time={known.time} />
        <div className="article-skeleton" role="status">{bodySkeleton}</div>
      </article>
    </div>;
  }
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
    return <section className="reader-screen x-article" aria-label="Article">
      <div className="article-view">
        <div className="article-toprow">
          <button className="article-back" data-back aria-label="Back" onClick={() => goBack({ screen: "home" })}><ArrowLeft size={20} /></button>
        </div>
        <div className="reader-error" role="alert"><p>This article could not be found.</p></div>
      </div>
    </section>;
  }
  return <section className="reader-screen x-article" aria-label="Article">
    <ArticleView id={id} onBack={() => goBack({ screen: "post", id })} backLabel="Back to post" />
    <PostSheet id={id} item={item} sourceUrl={item?.url} onBack={() => goBack({ screen: "home" })} />
  </section>;
}
