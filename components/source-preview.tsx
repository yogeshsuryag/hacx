"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, Globe } from "lucide-react";
import { type Item, category, domain, plain, safeUrl } from "@/lib/hn";
import { read } from "@/lib/client";
import { useApp } from "./app-context";
export function SourcePreview({ item }: { item: Item }) {
  const { prefs } = useApp(),
    ref = useRef<HTMLAnchorElement>(null);
  const [meta, setMeta] = useState<{ image?: string; description?: string }>(
    {},
  );
  const [imageFailed, setImageFailed] = useState(false);
  const url = safeUrl(item.url),
    site = domain(url),
    cat = category(item),
    title = plain(item.title || site);
  useEffect(() => {
    if (prefs.compact) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          void read<{ image?: string; description?: string }>(
            `/api/preview?id=${item.id}`,
          )
            .then(setMeta)
            .catch(() => {});
        }
      },
      { rootMargin: "200px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [item.id, prefs.compact]);
  if (!url) return null;
  return (
    <a
      ref={ref}
      className={`link-card link-${cat.replace(/[^a-z]/gi, "").toLowerCase()}`}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Read ${title} on ${site} (opens a new tab)`}
    >
      {meta.image && !imageFailed ? (
        <div className="source-image">
          <img
            src={meta.image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
        </div>
      ) : (
        <div className="link-art" aria-hidden="true">
          <span className="art-grid" />
          <div className="art-top">
            <span>{site}</span>
            <ArrowUpRight size={18} />
          </div>
          <strong>{title}</strong>
          <span className="art-bottom">
            <span className="source-dot" />
            {cat}
            <span>↗</span>
          </span>
        </div>
      )}
      <div className="source-caption">
        {meta.image && !imageFailed && <strong>{title}</strong>}
        {meta.description && <p>{meta.description}</p>}
        <div className="link-footer">
          <Globe size={13} />
          <span>{site}</span>
          <ExternalLink size={13} />
        </div>
      </div>
    </a>
  );
}
