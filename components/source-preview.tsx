"use client";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowUpRight, ExternalLink, Globe } from "lucide-react";
import { type Item, domain, plain, safeUrl } from "@/lib/hn";
import { read } from "@/lib/client";
import { trackSignal } from "@/lib/foryou/client";
import { useApp } from "./app-context";
import { ImageViewer } from "./image-viewer";

type ViewerState = {
  src: string;
  rect: DOMRect;
  href: string;
  naturalWidth: number;
  naturalHeight: number;
};

export function SourcePreview({ item }: { item: Item }) {
  const { prefs } = useApp(),
    ref = useRef<HTMLAnchorElement>(null),
    imageRef = useRef<HTMLDivElement>(null),
    imageButtonRef = useRef<HTMLButtonElement>(null),
    [viewer, setViewer] = useState<ViewerState | null>(null);
  const [meta, setMeta] = useState<{ image?: string; description?: string }>(
    {},
  );
  const [imageFailed, setImageFailed] = useState(false);
  const url = safeUrl(item.url),
    site = domain(url),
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
  const openViewer = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const box = imageRef.current;
    if (!box || !meta.image || !url) return;
    const thumb = box.querySelector("img");
    setViewer({
      src: meta.image,
      rect: box.getBoundingClientRect(),
      href: url,
      naturalWidth: thumb?.naturalWidth ?? 0,
      naturalHeight: thumb?.naturalHeight ?? 0,
    });
  };
  if (!url) return null;
  const label = `Read ${title} on ${site} (opens a new tab)`;
  const viewerNode = viewer ? (
    <ImageViewer
      src={viewer.src}
      rect={viewer.rect}
      href={viewer.href}
      naturalWidth={viewer.naturalWidth}
      naturalHeight={viewer.naturalHeight}
      getRect={() => imageRef.current?.getBoundingClientRect() ?? null}
      onClose={() => {
        setViewer(null);
        requestAnimationFrame(() =>
          imageButtonRef.current?.focus({ preventScroll: true }),
        );
      }}
    />
  ) : null;

  // Text-only links: one muted domain line, no bordered box and no duplicate
  // "From …" caption. A real preview card exists only with an og:image.
  if (!meta.image || imageFailed) {
    return (
      <>
        <a
          ref={ref}
          className="story-domain"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          onClick={() => trackSignal(item, "open_link")}
        >
          <span>{site}</span>
          <ArrowUpRight size={12} aria-hidden="true" />
        </a>
        {viewerNode}
      </>
    );
  }
  return (
    <>
      <a
        ref={ref}
        className="link-card"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        onClick={() => trackSignal(item, "open_link")}
      >
        <div className="source-image" ref={imageRef} onClick={openViewer}>
          <img
            src={meta.image}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
          <button
            type="button"
            className="source-image-button"
            aria-label="View image"
            ref={imageButtonRef}
            onClick={openViewer}
          />
        </div>
        <div className="source-caption">
          {meta.description && <p>{meta.description}</p>}
          <div className="link-footer">
            <Globe size={13} />
            <span>{site}</span>
            <ExternalLink size={13} />
          </div>
        </div>
      </a>
      {viewerNode}
    </>
  );
}
