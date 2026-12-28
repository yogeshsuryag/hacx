"use client";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUpRight, BookOpen } from "lucide-react";
import { type Item, domain, plain, safeUrl } from "@/lib/hn";
import { readingTime } from "@/lib/reading-time";
import { read } from "@/lib/client";
import { shouldOpenInApp, inAppBrowserContext } from "@/lib/external-link";
import { trackSignal } from "@/lib/foryou/client";
import type { LinkPreview } from "@/lib/link-preview";
import { useApp } from "./app-context";

type Preview = Partial<LinkPreview>;
const EMPTY_PREVIEW: Preview = {};
type PreviewEntry = { id: number; run: () => void; cancelQueued: () => boolean; dispose: () => void };
const previews = new Map<number, Preview>();
const failedImages = new Set<string>();
const MAX_FAILED_IMAGES = 200;
const MAX_PREVIEW_CONCURRENCY = 4;
const previewQueue: PreviewEntry[] = [];
let activePreviewFetches = 0;

function recordFailedImage(src: string) {
  if (failedImages.has(src)) return;
  if (failedImages.size >= MAX_FAILED_IMAGES) {
    const oldest = failedImages.values().next().value;
    if (oldest !== undefined) failedImages.delete(oldest);
  }
  failedImages.add(src);
}

function isSvgImage(src: string) {
  return src.startsWith("data:image/svg+xml") || /\.svg(?:$|[?#])/i.test(src);
}

function isBrokenImage(img: HTMLImageElement, src: string) {
  const { naturalWidth, naturalHeight } = img;
  if (naturalWidth === 1 && naturalHeight === 1) return true;
  if (naturalWidth === 0 || naturalHeight === 0) return !isSvgImage(src);
  return false;
}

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
          if (!value || typeof value !== "object") return;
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
export function SourcePreview({ item, detail }: { item: Item; detail: boolean }) {
  const { prefs, openWeb, nav } = useApp(),
    ref = useRef<HTMLAnchorElement>(null),
    imgRef = useRef<HTMLImageElement>(null),
    [metaState, setMetaState] = useState<{ id: number; value: Preview }>(() => ({
      id: item.id,
      value: previews.get(item.id) || {},
    })),
    [loadingId, setLoadingId] = useState<number | null>(null),
    [failedImage, setFailedImage] = useState<string>();
  const meta = metaState.id === item.id ? metaState.value : (previews.get(item.id) || EMPTY_PREVIEW);
  const loading = loadingId === item.id;
  const url = safeUrl(item.url),
    site = meta.site?.trim() || domain(url),
    article = meta.kind === "article",
    candidateImage = !prefs.compact ? meta.image?.trim() || undefined : undefined,
    image = candidateImage && failedImage !== candidateImage && !failedImages.has(candidateImage) ? candidateImage : undefined;
  useEffect(() => {
    const img = imgRef.current;
    if (!image || !img || !img.complete || !img.currentSrc || img.getAttribute("src") !== image) return;
    if (isBrokenImage(img, image)) {
      recordFailedImage(image);
      setFailedImage(image);
    }
  }, [image]);
  useEffect(() => {
    // The state initializer already picked up a cache hit. Disconnect both
    // observers once this card has resolved, including after a tab switch.
    if (previews.get(item.id) === meta) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    let handle: ReturnType<typeof enqueuePreview> | null = null;
    let inViewport = false;
    const clearLoading = () => setLoadingId(prev => (prev === item.id ? null : prev));
    const maybeStart = () => {
      const hit = previews.get(item.id);
      if (hit) { setMetaState({ id: item.id, value: hit }); clearLoading(); return; }
      if (handle || !inViewport || !isCardActive(node)) return;
      setLoadingId(item.id);
      handle = enqueuePreview(
        item.id,
        value => { setMetaState({ id: item.id, value }); clearLoading(); },
        () => { handle = null; clearLoading(); },
      );
    };
    const observer = new IntersectionObserver(entries => {
      inViewport = entries.some(entry => entry.isIntersecting);
      if (!inViewport && handle?.cancelQueued()) {
        handle = null;
        clearLoading();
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
  }, [item.id, meta]);
  // A long press must reach the browser's context menu / new-tab gesture.
  const press = useRef({ long: false, timer: 0, x: 0, y: 0 });
  useEffect(() => {
    const gesture = press.current;
    return () => window.clearTimeout(gesture.timer);
  }, []);
  const warmTarget = () => {
    if (article) void import("@/components/reader");
    else if (prefs.openLinksInHacx && inAppBrowserContext()) void import("@/components/web-sheet");
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    warmTarget();
    press.current.long = false;
    press.current.x = event.clientX;
    press.current.y = event.clientY;
    window.clearTimeout(press.current.timer);
    if (event.pointerType !== "touch") return;
    press.current.timer = window.setTimeout(() => { press.current.long = true; }, 500);
  };
  const cancelLongPress = () => window.clearTimeout(press.current.timer);
  const onPointerMove = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) cancelLongPress();
  };
  const onClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation();
    const long = press.current.long;
    press.current.long = false;
    // Preserve the native context menu, but suppress its trailing touch click.
    // Keyboard activation (detail zero) must still work after a context menu.
    if (long && event.detail > 0) {
      event.preventDefault();
      return;
    }
    trackSignal(item, "open_link");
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
  const title = meta.title?.trim() || site;
  const label = title === site ? site : `${title} · ${site}`;
  const headline = plain(item.title).toLowerCase();
  const duration = article && readingTime(meta.words);
  const compact = prefs.compact && !detail;
  const description = meta.description?.trim();
  const excerpt = article && !compact && description &&
    ![headline, title.toLowerCase()].includes(description.toLowerCase()) && description;
  // Keep the publisher headline in the link's accessible name. In the card
  // itself the excerpt already sits directly beneath the HN headline.
  const showTitle = !excerpt && title !== site && headline !== title.toLowerCase();
  const sourceOnly = compact || (!showTitle && !excerpt && (article || !image));
  const source = (
    <span className="x-card-origin">
      {article && <BookOpen size={15} aria-hidden="true" />}
      <span className="x-card-site">{site}</span>
      {duration && <span className="x-card-duration">· {duration}</span>}
      {!article && <ArrowUpRight size={15} aria-hidden="true" />}
    </span>
  );
  const handlers = {
    onClick,
    onPointerDown,
    onFocus: warmTarget,
    onPointerMove,
    onPointerUp: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onContextMenu: () => { press.current.long = true; cancelLongPress(); },
  };
  // Keep one stable link as metadata arrives, including during a touch gesture.
  const layout = article && !sourceOnly ? "x-card-large" : "x-card-compact";
  return <a
    ref={ref}
    className={`x-card ${layout}${!image && !article ? " is-bare" : ""}${sourceOnly ? " x-card-source" : ""}`}
    data-kind={article ? "article" : "link"}
    aria-busy={loading || undefined}
    href={url}
    target="_blank"
    rel="noopener noreferrer"
    aria-label={article ? [`Article: ${label}`, duration].filter(Boolean).join(" · ") : label}
    {...handlers}
  >
    {sourceOnly ? source : (
      <>
        {!article && image && (
          <span className="x-card-thumb"><img ref={imgRef} src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={event => {
            if (isBrokenImage(event.currentTarget, image)) {
              recordFailedImage(image);
              setFailedImage(image);
            }
          }} onError={() => {
            recordFailedImage(image);
            setFailedImage(image);
          }} /></span>
        )}
        <span className="x-card-body">
          {showTitle && <strong className="x-card-title">{title}</strong>}
          {excerpt && <span className="x-card-excerpt">{excerpt}</span>}
          {source}
        </span>
      </>
    )}
  </a>;
}
