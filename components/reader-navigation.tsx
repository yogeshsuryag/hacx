"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, List, Bookmark } from "lucide-react";
import { saveLocal, stored } from "@/lib/client";
import { useDismissMenu } from "@/components/common";
import { useApp } from "@/components/app-context";

type Place = { id: number; block: number; fraction: number; percent: number; length: number };
type Section = { element: HTMLElement; label: string };

// Keep only numeric offsets on this device. A paragraph survives font and width
// changes much better than a window scroll offset. Discard changed extracts.
function places(key: string): Place[] {
  const raw = stored<Place[]>(key, []);
  return Array.isArray(raw) ? raw.filter(p => p && Number.isSafeInteger(p.id) && Number.isSafeInteger(p.block) &&
    p.block >= 0 && Number.isFinite(p.fraction) && p.fraction >= 0 && p.fraction <= 1 &&
    Number.isInteger(p.percent) && p.percent > 0 && p.percent < 100) : [];
}

function firstVisible(blocks: HTMLCollection, top: number) {
  let low = 0, high = blocks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (blocks[mid].getBoundingClientRect().bottom < top) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function ReaderNavigation({ id, length, active, article, header }: {
  id: number;
  length: number;
  active: boolean;
  article: RefObject<HTMLElement | null>;
  header: RefObject<HTMLDivElement | null>;
}) {
  const { user } = useApp();
  const key = `hacx-reading-position:${user ? "user:" + user.id : "guest"}`;
  const [saved, setSaved] = useState<Place>();
  const [sections, setSections] = useState<Section[]>([]);
  const [section, setSection] = useState(-1);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  useDismissMenu(open && active, () => setOpen(false), container);

  useEffect(() => {
    const el = article.current;
    const body = el?.querySelector(".reader-content");
    const bar = progress.current;
    if (!active || !body || !bar || !el) return;
    const headings = Array.from(body.querySelectorAll<HTMLElement>("h1,h2,h3,h4"))
      .map(element => ({ element, label: element.textContent?.trim() || "" })).filter(h => h.label);
    const sheet = el.closest(".x-article")?.querySelector<HTMLElement>(".post-sheet");
    const start = places(key).find(p => p.id === id && p.length === length && p.block < body.children.length);
    let frame = 0, timer = 0, pending: Place | null | undefined;
    let previous = -2;
    let offered = false;
    const flush = () => {
      if (pending === undefined) return;
      const others = places(key).filter(p => p.id !== id);
      saveLocal(key, pending ? [pending, ...others].slice(0, 40) : others);
      pending = undefined;
    };
    function measure(scrolling: boolean) {
      if (!el || !bar || !body || !el.getClientRects().length || sheet?.dataset.peek === "open") return;
      const rect = el.getBoundingClientRect();
      const top = header.current?.offsetHeight || 52;
      const bottom = sheet?.getBoundingClientRect().top ?? window.innerHeight;
      const total = rect.height - (bottom - top);
      const ratio = total > 0 ? Math.min(1, Math.max(0, (top - rect.top) / total)) : 0;
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
      const index = firstVisible(body.children, top);
      const block = body.children[index]?.getBoundingClientRect();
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
      if (!scrolling || !reading || total <= 0) return;
      if (offered) { setSaved(undefined); offered = false; }
      pending = !block || ratio >= 0.99 ? null : {
        id, length, block: index, percent: Math.max(1, Math.round(ratio * 100)),
        fraction: Math.max(0, (top - block.top) / Math.max(block.height, 1)),
      };
      clearTimeout(timer);
      timer = window.setTimeout(flush, 400);
    }
    let scrolled = false;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure(scrolled);
        scrolled = false;
      });
    };
    const onScroll = () => { scrolled = true; schedule(); };
    const init = requestAnimationFrame(() => {
      setSections(headings);
      offered = !!start && window.scrollY < 8;
      setSaved(offered ? start : undefined);
      setOpen(false);
      measure(false);
    });
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", flush);
    sheet?.addEventListener("transitionend", schedule);
    return () => {
      cancelAnimationFrame(init);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", flush);
      sheet?.removeEventListener("transitionend", schedule);
      flush();
    };
  }, [id, length, active, key, article, header]);

  const jump = (target: Element | undefined, fraction = 0) => {
    setOpen(false);
    setSaved(undefined);
    const rect = target?.getBoundingClientRect();
    const y = rect ? rect.top + window.scrollY + rect.height * fraction - (header.current?.offsetHeight || 52) - (target?.matches("h1,h2,h3,h4") ? 14 : 0) : 0;
    window.scrollTo({ top: y, behavior: "instant" });
    if (target instanceof HTMLElement) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    } else header.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  return <>
    {saved ? (
      <button className="reader-jump" aria-label={`Resume reading at ${saved.percent}%`}
        onClick={() => jump(article.current?.querySelector(".reader-content")?.children[saved.block], saved.fraction)}>
        <Bookmark size={15} aria-hidden />Resume · {saved.percent}%
      </button>
    ) : sections.length > 0 && (
      <div className="reader-outline" ref={container} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
        <button className="reader-jump" aria-label="Article contents" aria-haspopup="menu" aria-expanded={open}
          onClick={() => setOpen(value => !value)}>
          {section < 0 && <List size={17} aria-hidden />}
          <span>{sections[section]?.label || "Contents"}</span>
          <ChevronDown size={15} aria-hidden />
        </button>
        {open && <div role="menu" aria-label="Article contents">
          <button role="menuitem" aria-current={section < 0 ? "location" : undefined} onClick={() => jump(undefined)}>Beginning</button>
          {sections.map(({ element, label }, i) => <button role="menuitem" key={i}
            aria-current={i === section ? "location" : undefined} onClick={() => jump(element)}>{label}</button>)}
        </div>}
      </div>
    )}
    <div className="reader-progress" aria-hidden="true"><span ref={progress} /></div>
  </>;
}
