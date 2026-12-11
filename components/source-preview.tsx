"use client";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Globe } from "lucide-react";
import { type Item, domain, safeUrl } from "@/lib/hn";
import { read } from "@/lib/client";
import { shouldOpenInApp, inAppBrowserContext } from "@/lib/external-link";
import { trackSignal } from "@/lib/foryou/client";
import type { LinkPreview } from "@/lib/link-preview";
import { useApp } from "./app-context";

type Preview = Partial<LinkPreview>;
const previews = new Map<number, Preview>();

/**
 * Round 19: X-style link cards replace the "Read" button and plain outbound
 * links. A long read (server-side extraction, >600 words of clear main
 * content) gets the large text-only article card and opens the native Article view, on
 * every device. Anything else gets the compact 1:1 card and opens the in-app
 * browser on phones/PWAs, or a new tab on desktop. Modified clicks and long
 * presses always keep the browser's own link behaviour.
 */
export function SourcePreview({ item }: { item: Item }) {
  const { prefs, openWeb, nav } = useApp(),
    ref = useRef<HTMLAnchorElement>(null),
    [meta, setMeta] = useState<Preview>(() => previews.get(item.id) || {}),
    [imageFailed, setImageFailed] = useState(false);
  const url = safeUrl(item.url),
    site = meta.site || domain(url),
    article = meta.kind === "article",
    image = !prefs.compact && !imageFailed ? meta.image : undefined;
  useEffect(() => {
    if (previews.has(item.id)) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void read<Preview>(`/api/preview?id=${item.id}`).then(value => {
        previews.set(item.id, value);
        setMeta(value);
      }).catch(() => {});
    }, { rootMargin: "200px" });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [item.id]);
  // A long press must reach the browser's context menu / new-tab gesture.
  const press = useRef({ long: false, timer: 0, x: 0, y: 0 });
  const onPointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (article) void import("@/components/reader");
    else if (prefs.openLinksInHacx && inAppBrowserContext()) void import("@/components/web-sheet");
    press.current.long = false;
    press.current.x = event.clientX;
    press.current.y = event.clientY;
    if (event.pointerType !== "touch") return;
    window.clearTimeout(press.current.timer);
    press.current.timer = window.setTimeout(() => { press.current.long = true; }, 500);
  };
  const cancelLongPress = () => window.clearTimeout(press.current.timer);
  const onPointerMove = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) cancelLongPress();
  };
  const onClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation();
    trackSignal(item, "open_link");
    const long = press.current.long;
    press.current.long = false;
    if (long) return;
    if (article) {
      // The Article view works everywhere; only modified clicks stay native.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      nav({ screen: "reader", id: item.id });
      return;
    }
    if (shouldOpenInApp(event, prefs.openLinksInHacx)) {
      event.preventDefault();
      openWeb(item, event.currentTarget);
    }
  };
  if (!url) return null;
  const title = meta.title || site;
  const handlers = {
    onClick,
    onPointerDown,
    onPointerMove,
    onPointerUp: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onContextMenu: () => { press.current.long = true; cancelLongPress(); },
  };
  const img = (className: string) => image
    ? <span className={className}><img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} /></span>
    : null;
  if (article) {
    // X article card: no cover banner, just title, 2-line excerpt and site.
    return <a ref={ref} className="x-card x-card-large" data-kind="article" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Article: ${title} · ${site}`} {...handlers}>
      <span key="body" className="x-card-body">
        <strong className="x-card-title">{title}</strong>
        {meta.description && <span className="x-card-excerpt">{meta.description}</span>}
        <span className="x-card-site">{site}</span>
      </span>
    </a>;
  }
  return <a ref={ref} className={`x-card x-card-compact${image ? "" : " is-bare"}`} data-kind={article ? "article" : "link"} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${title} · ${site}`} {...handlers}>
    {img("x-card-thumb") || <span key="thumb" className="x-card-thumb x-card-glyph" aria-hidden="true"><Globe size={22} /></span>}
    <span key="body" className="x-card-body">
      <strong className="x-card-title">{title}</strong>
      {title !== site && <span className="x-card-site">{site}</span>}
    </span>
  </a>;
}
