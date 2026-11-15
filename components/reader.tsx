"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { api, read } from "@/lib/client";
import type { Item } from "@/lib/hn";
import { useApp } from "@/components/app-context";

type Article = { title: string; author: string; content: string; url: string };

export function Reader({ id }: { id: number }) {
  const { nav } = useApp();
  const [article, setArticle] = useState<Article>();
  const [error, setError] = useState("");
  const [source, setSource] = useState("");
  useEffect(() => {
    let active = true;
    void read<{ item?: Item }>(`/api/hn?action=item&id=${id}`).then(value => { if (active && value.item?.url) setSource(value.item.url); }).catch(() => {});
    void api<Article>(`/api/reader?id=${id}`).then(value => { if (active) { setArticle(value); setSource(value.url); } }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "The article could not be loaded."); });
    return () => { active = false; };
  }, [id]);
  const fallback = article?.url || source;
  return <section className="reader-screen" aria-label="Reader">
    <header className="reader-header">
      <button className="icon-button" aria-label="Back to post" onClick={() => {
        if (history.state?.hacx) history.back();
        else {
          history.replaceState({ ...(history.state || {}), hacx: true }, "", `/?post=${id}`);
          nav({ screen: "post", id });
        }
      }}><ArrowLeft size={20} /></button>
      <strong>Reader</strong>
      {fallback && <a className="icon-button" href={fallback} target="_blank" rel="noopener noreferrer" aria-label="Open source"><ExternalLink size={18} /></a>}
    </header>
    {error ? <div className="reader-error" role="alert"><p>{error}</p><a href={fallback || `https://news.ycombinator.com/item?id=${id}`} target="_blank" rel="noopener noreferrer">Open source link <ExternalLink size={15} /></a></div> : article ? <article className="reader-article">
      <h1>{article.title}</h1>
      {article.author && <p className="reader-byline">{article.author}</p>}
      <div className="reader-content" dangerouslySetInnerHTML={{ __html: article.content }} />
      <a className="reader-source" href={article.url} target="_blank" rel="noopener noreferrer">Continue at source <ExternalLink size={15} /></a>
    </article> : <div className="reader-loading" aria-label="Loading article" />}
  </section>;
}
