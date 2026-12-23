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
type PreviewEntry = { id: number; run: () => void; cancelQueued: () => boolean; dispose: () => void };
const previews = new Map<number, Preview>();
const MAX_PREVIEW_CONCURRENCY = 4;
const previewQueue: PreviewEntry[] = [];
let activePreviewFetches = 0;

function drainPreviewQueue() {
  while (activePreviewFetches < MAX_PREVIEW_CONCURRENCY && previewQueue.length > 0) {
    const next = previewQueue.shift();
    if (!next) break;
    activePreviewFetches++;
    next.run();
  }
}

function enqueuePreview(id: number, onResult: (value: Preview) => void, onDone: () => void) {
  let active = true;
  let started = false;
  const entry = {
    id,
    run: () => {
      started = true;
      void read<Preview>(`/api/preview?id=${id}`)
        .then(value => {
          previews.set(id, value);
          if (active) onResult(value);
        })
        .catch(() => {})
        .finally(() => {
          activePreviewFetches = Math.max(0, activePreviewFetches - 1);
          if (active) onDone();
          drainPreviewQueue();
        });
    },
    cancelQueued: () => {
      if (started) return false;
      const index = previewQueue.indexOf(entry);
      if (index !== -1) previewQueue.splice(index, 1);
      return true;
    },
    dispose: () => {
      active = false;
      if (!started) {
        const index = previewQueue.indexOf(entry);
        if (index !== -1) previewQueue.splice(index, 1);
      }
    },
  };
  previewQueue.push(entry);
  drainPreviewQueue();
  return entry;
}

function isCardActive(element: HTMLElement | null) {
  return Boolean(element && !element.closest("[inert], [aria-hidden='true'], [hidden]"));
}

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
    [loading, setLoading] = useState(false),
    [imageFailed, setImageFailed] = useState(false);
  const url = safeUrl(item.url),
    site = meta.site || domain(url),
    article = meta.kind === "article",
    image = !prefs.compact && !imageFailed ? meta.image : undefined;
  useEffect(() => {
    const existing = previews.get(item.id);
    if (existing) { setMeta(existing); return; }
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    let handle: ReturnType<typeof enqueuePreview> | null = null;
    let inViewport = false;
    const maybeStart = () => {
      const hit = previews.get(item.id);
      if (hit) { setMeta(hit); return; }
      if (handle || !inViewport || !isCardActive(node)) return;
      setLoading(true);
      handle = enqueuePreview(
        item.id,
        value => setMeta(value),
        () => { handle = null; setLoading(false); },
      );
    };
    const observer = new IntersectionObserver(entries => {
      inViewport = entries.some(entry => entry.isIntersecting);
      if (!inViewport && handle?.cancelQueued()) {
        handle = null;
        setLoading(false);
        return;
      }
      if (inViewport) maybeStart();
    }, { rootMargin: "200px" });
    observer.observe(node);
    const containers = [node.closest(".home-feed-pane"), node.closest(".screen-motion")].filter((el): el is HTMLElement => Boolean(el));
    const attrObserver = typeof MutationObserver === "function" && containers.length
      ? new MutationObserver(() => {
        if (!isCardActive(node)) return;
        observer.unobserve(node);
        observer.observe(node);
        maybeStart();
      })
      : null;
    for (const container of containers) {
      attrObserver?.observe(container, { attributes: true, attributeFilter: ["inert", "aria-hidden", "hidden"] });
    }
    return () => {
      observer.disconnect();
      attrObserver?.disconnect();
      handle?.dispose();
    };
  }, [item.id]);
  // A long press must reach the browser's context menu / new-tab gesture.
  const press = useRef({ long: false, timer: 0, x: 0, y: 0 });
  const warmTarget = () => {
    if (article) void import("@/components/reader");
    else if (prefs.openLinksInHacx && inAppBrowserContext()) void import("@/components/web-sheet");
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    warmTarget();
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
    onFocus: warmTarget,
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
  return <a ref={ref} className={`x-card x-card-compact${image ? "" : " is-bare"}${loading ? " is-loading" : ""}`} data-kind={article ? "article" : "link"} aria-busy={loading || undefined} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${title} · ${site}`} {...handlers}>
    {img("x-card-thumb") || <span key="thumb" className="x-card-thumb x-card-glyph" aria-hidden="true"><Globe size={22} /></span>}
    <span key="body" className="x-card-body">
      <strong className="x-card-title">{title}</strong>
      {title !== site && <span className="x-card-site">{site}</span>}
    </span>
  </a>;
}
