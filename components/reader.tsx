"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { api, read } from "@/lib/client";
import type { Item } from "@/lib/hn";
import { useApp } from "@/components/app-context";

export type Article = { title: string; author: string; content: string; url: string };

/**
 * Reader content only: fetches and renders the sanitized article. Both the
 * reader screen and the in-app browser's fallback use this so their content
 * and error states stay identical.
 */
export function ArticleView({
  id,
  onSource,
  onError,
}: {
  id: number;
  onSource?: (url: string) => void;
  onError?: (message: string) => void;
}) {
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [source, setSource] = useState("");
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
  const fallback = article?.url || source;
  return <>
    {error ? <div className="reader-error" role="alert"><p>{error}</p><a href={fallback || `https://news.ycombinator.com/item?id=${id}`} target="_blank" rel="noopener noreferrer">Open source link <ExternalLink size={15} /></a></div>
      : article ? <article className="reader-article">
        <h1>{article.title}</h1>
        {article.author && <p className="reader-byline">{article.author}</p>}
        <div className="reader-content" dangerouslySetInnerHTML={{ __html: article.content }} />
        <a className="reader-source" href={article.url} target="_blank" rel="noopener noreferrer">Continue at source <ExternalLink size={15} /></a>
      </article> : <div className="reader-loading" aria-label="Loading article" />}
  </>;
}

export function Reader({ id }: { id: number }) {
  const { goBack } = useApp();
  const [source, setSource] = useState("");
  return <section className="reader-screen" aria-label="Reader">
    <header className="reader-header">
      <button className="icon-button" data-back aria-label="Back to post" onClick={() => goBack({ screen: "post", id })}><ArrowLeft size={20} /></button>
      <strong>Reader</strong>
      {source && <a className="icon-button" href={source} target="_blank" rel="noopener noreferrer" aria-label="Open source"><ExternalLink size={18} /></a>}
    </header>
    <ArticleView id={id} onSource={setSource} />
  </section>;
}
