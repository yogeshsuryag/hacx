"use client";
import { useLayoutEffect, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { ChevronDown, List, Bookmark } from "lucide-react";
import { saveLocal, stored } from "@/lib/client";
import { useDismissMenu } from "@/components/common";
import { useApp } from "@/components/app-context";

type Place = { id: number; block: number; fraction: number; percent: number; length: number };
type Section = { element: HTMLElement; label: string; depth: number };

// Keep only numeric offsets on this device. A paragraph survives font and width
// changes much better than a window scroll offset. Discard changed extracts.
function places(key: string): Place[] {
  const raw = stored<Place[]>(key, []);
  return Array.isArray(raw) ? raw.filter(p => p && Number.isSafeInteger(p.id) && Number.isSafeInteger(p.block) &&
    p.block >= 0 && Number.isSafeInteger(p.length) && p.length > 0 &&
    Number.isFinite(p.fraction) && p.fraction >= 0 && p.fraction <= 1 &&
    Number.isInteger(p.percent) && p.percent > 0 && p.percent < 100) : [];
}

function firstVisible(blocks: HTMLCollection, top: number) {
  let low = 0, high = blocks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (blocks[mid].getBoundingClientRect().bottom <= top) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function ReaderNavigation({ id, length, active, article, header, open, onToggle, onClose, onCloseAll }: {
  id: number;
  length: number;
  active: boolean;
  article: RefObject<HTMLElement | null>;
  header: RefObject<HTMLDivElement | null>;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onCloseAll: () => void;
}) {
  const { user } = useApp();
  const key = `hacx-reading-position:${user ? "user:" + user.id : "guest"}`;
  const [saved, setSaved] = useState<Place>();
  const [sections, setSections] = useState<Section[]>([]);
  const [section, setSection] = useState(-1);
  const container = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const onCloseAllRef = useRef(onCloseAll);
  useLayoutEffect(() => { onCloseAllRef.current = onCloseAll; }, [onCloseAll]);
  useDismissMenu(open && active, onClose, container);

  useEffect(() => {
    if (!open || !active) return;
    const selected = menuRef.current?.querySelector<HTMLElement>('[aria-current="location"]');
    selected?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  useEffect(() => {
    const el = article.current;
    const body = el?.querySelector(".reader-content");
    const bar = progress.current;
    if (!active || !body || !bar || !el) return;
    const rawHeadings = Array.from(body.querySelectorAll<HTMLElement>("h1,h2,h3,h4"))
      .map(element => ({
        element,
        label: element.textContent?.replace(/\s+/g, " ").trim() || "",
        level: Number(element.tagName[1]) || 2,
      }))
      .filter(h => h.label);
    const minLevel = rawHeadings.length ? Math.min(...rawHeadings.map(h => h.level)) : 2;
    const headings: Section[] = rawHeadings.map(({ element, label, level }) => ({
      element,
      label,
      depth: Math.min(3, Math.max(0, level - minLevel)),
    }));
    const sheet = el.closest(".x-article")?.querySelector<HTMLElement>(".post-sheet");
    const start = places(key).find(p => p.id === id && p.length === length && p.block < body.children.length);
    let frame = 0, timer = 0, pending: Place | null | undefined;
    let previous = -2;
    let offered = false;
    let lastWidth = el.clientWidth;
    let readAnchor: { block: Element; fraction: number; gap: number } | null = null;
    const flush = () => {
      if (pending === undefined) return;
      const others = places(key).filter(p => p.id !== id);
      saveLocal(key, pending ? [pending, ...others].slice(0, 40) : others);
      pending = undefined;
    };
    const captureAnchor = (elBlock: Element | undefined, top: number) => {
      if (!elBlock || window.scrollY <= 0) {
        readAnchor = null;
        return;
      }
      const rect = elBlock.getBoundingClientRect();
      if (rect.top <= top && rect.height > 0) {
        readAnchor = { block: elBlock, fraction: (top - rect.top) / rect.height, gap: 0 };
      } else if (rect.top < window.innerHeight) {
        readAnchor = { block: elBlock, fraction: 0, gap: rect.top - top };
      }
    };
    function measure(scrolling: boolean) {
      if (!el || !bar || !body || !el.getClientRects().length || sheet?.dataset.peek === "open") return;
      const top = header.current?.offsetHeight || 52;
      const width = el.clientWidth;
      const widthChanged = width > 0 && lastWidth > 0 && Math.abs(width - lastWidth) >= 2;
      if (widthChanged) {
        lastWidth = width;
        if (readAnchor && readAnchor.block.isConnected && window.scrollY > 0) {
          const anchorRect = readAnchor.block.getBoundingClientRect();
          const delta = anchorRect.top + readAnchor.fraction * anchorRect.height - readAnchor.gap - top;
          if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
        }
      } else if (width > 0) {
        lastWidth = width;
      }
      const rect = el.getBoundingClientRect();
      const bottom = sheet?.getBoundingClientRect().top ?? window.innerHeight;
      const total = rect.height - (bottom - top);
      const ratio = total > 0 ? Math.min(1, Math.max(0, (top - rect.top) / total)) : 0;
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
      const index = firstVisible(body.children, top);
      const blockEl = body.children[index];
      const block = blockEl?.getBoundingClientRect();
      const reading = body.getBoundingClientRect().top <= top + 1;
      let current = -1;
      if (reading) {
        let end = headings.length;
        while (current + 1 < end) {
          const mid = (current + end) >>> 1;
          if (headings[mid].element.getBoundingClientRect().top <= top + 20) current = mid;
          else end = mid;
        }
      }
      if (current !== previous) {
        previous = current;
        setSection(current);
      }
      if (!widthChanged && (scrolling || !readAnchor || window.scrollY <= 0)) {
        captureAnchor(reading ? blockEl : undefined, top);
      }
      if (widthChanged || !scrolling || !reading || total <= 0) return;
      if (offered) { setSaved(undefined); offered = false; }
      pending = !block || ratio >= 0.99 ? null : {
        id, length, block: index, percent: Math.max(1, Math.round(ratio * 100)),
        fraction: Math.max(0, Math.min(1, (top - block.top) / Math.max(block.height, 1))),
      };
      clearTimeout(timer);
      timer = window.setTimeout(flush, 400);
    }
    let scrolled = false;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const didScroll = scrolled;
        scrolled = false;
        measure(didScroll);
      });
    };
    const onScroll = () => { scrolled = true; schedule(); };
    const onResize = schedule;
    const init = requestAnimationFrame(() => {
      setSections(headings);
      offered = !!start && window.scrollY < 8;
      setSaved(offered ? start : undefined);
      onCloseAllRef.current();
      measure(false);
    });
    const observer = new ResizeObserver(onResize);
    observer.observe(el);
    let sheetObserver: MutationObserver | undefined;
    if (sheet && typeof MutationObserver !== "undefined") {
      sheetObserver = new MutationObserver(() => {
        if (sheet.dataset.peek === "open") onCloseAllRef.current();
        else schedule();
      });
      sheetObserver.observe(sheet, { attributes: true, attributeFilter: ["data-peek"] });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", flush);
    sheet?.addEventListener("transitionend", schedule);
    return () => {
      cancelAnimationFrame(init);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      observer.disconnect();
      sheetObserver?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", flush);
      sheet?.removeEventListener("transitionend", schedule);
      flush();
    };
  }, [id, length, active, key, article, header]);

  const jump = (target: Element | undefined, fraction = 0) => {
    onClose();
    setSaved(undefined);
    const rect = target?.getBoundingClientRect();
    const y = rect ? Math.max(0, rect.top + window.scrollY + rect.height * fraction - (header.current?.offsetHeight || 52) - (target?.matches("h1,h2,h3,h4") ? 14 : 0)) : 0;
    window.scrollTo({ top: y, behavior: "instant" });
    if (target instanceof HTMLElement) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    } else header.current?.querySelector("button")?.focus({ preventScroll: true });
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Home" && event.key !== "End") return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    if (!items.length) return;
    event.preventDefault();
    items[event.key === "Home" ? 0 : items.length - 1].focus();
  };

  const currentLabel = sections[section]?.label;
  return <>
    {saved ? (
      <button type="button" className="reader-jump" aria-label={`Resume reading at ${saved.percent}%`}
        onClick={() => jump(article.current?.querySelector(".reader-content")?.children[saved.block], saved.fraction)}>
        <Bookmark size={15} aria-hidden="true" /><span>Resume · {saved.percent}%</span>
      </button>
    ) : sections.length > 0 && (
      <div className="reader-outline" ref={container} onKeyDown={onMenuKeyDown} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onClose();
      }}>
        <button
          type="button"
          className="reader-jump"
          aria-label={currentLabel ? `Article contents: ${currentLabel}` : "Article contents"}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={onToggle}
        >
          <List className={section < 0 ? undefined : "reader-section-icon"} size={17} aria-hidden="true" />
          <span>{currentLabel || "Contents"}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        {open && (
          <div ref={menuRef} role="menu" aria-label="Article contents">
            <button type="button" role="menuitem" aria-current={section < 0 ? "location" : undefined} onClick={() => jump(undefined)}>Beginning</button>
            {sections.map(({ element, label, depth }, i) => (
              <button
                type="button"
                role="menuitem"
                key={i}
                data-level={depth || undefined}
                aria-current={i === section ? "location" : undefined}
                onClick={() => jump(element)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    )}
    <div className="reader-progress" aria-hidden="true"><span ref={progress} /></div>
  </>;
}
