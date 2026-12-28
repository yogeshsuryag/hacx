"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import { Headphones, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import "./reader-narration.css";

type Paragraph = { element: HTMLElement; text: string };
type Status = "idle" | "playing" | "paused";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const MAX_CHUNK = 260;
const BLOCKS = "p,h1,h2,h3,h4,blockquote,li,figcaption";
const EXCLUDED_SEL = ".reader-narration,.reader-byline,.reader-error,.article-skeleton,.reader-end";
const EXCLUDED_TAGS = new Set([
  "BUTTON", "INPUT", "SELECT", "TEXTAREA", "OPTION", "LABEL", "FORM", "NAV", "ASIDE", "FOOTER", "DIALOG", "MENU",
  "MENUITEM", "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "IFRAME", "OBJECT", "AUDIO", "VIDEO", "CANVAS", "PRE",
]);
const CONTROL_ROLES = new Set([
  "button", "menu", "menubar", "menuitem", "dialog", "toolbar", "tablist", "tab", "navigation", "search", "status", "alert",
]);
const noop = () => () => {};
const speechReady = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

function isExcluded(el: Element, win: Window | null): boolean {
  if (EXCLUDED_TAGS.has(el.tagName) || el.matches(EXCLUDED_SEL)) return true;
  if ((el instanceof HTMLElement && el.hidden) || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("inert")) return true;
  const role = el.getAttribute("role");
  if (role && CONTROL_ROLES.has(role)) return true;
  const style = win?.getComputedStyle(el);
  return !!style && (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse");
}

function readVisibleText(node: Node, win: Window | null): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as Element;
  if (el.tagName === "BR") return " ";
  if (isExcluded(el, win)) return "";
  let out = "";
  for (let child = el.firstChild; child; child = child.nextSibling) out += readVisibleText(child, win);
  return out;
}

function collectParagraphs(root: HTMLElement | null): Paragraph[] {
  if (!root || root.closest("[hidden],[aria-hidden='true'],[inert]")) return [];
  const win = root.ownerDocument.defaultView;
  if (isExcluded(root, win)) return [];
  const body = root.querySelector<HTMLElement>(".reader-content");
  if (!body) return [];
  const items: Paragraph[] = [];
  const add = (el: HTMLElement) => {
    for (let cur: Element | null = el; cur && cur !== root; cur = cur.parentElement) {
      if (isExcluded(cur, win)) return;
    }
    const text = readVisibleText(el, win).replace(/\s+/g, " ").trim();
    if (text) items.push({ element: el, text });
  };
  const title = root.querySelector<HTMLElement>(":scope > h1");
  if (title) add(title);
  for (const el of body.querySelectorAll<HTMLElement>(BLOCKS)) {
    if ((el.tagName === "BLOCKQUOTE" || el.tagName === "LI") && el.querySelector(BLOCKS)) continue;
    add(el);
  }
  return items;
}

function splitChunks(text: string): string[] {
  if (text.length <= MAX_CHUNK) return [text];
  const chunks: string[] = [];
  let current = "";
  for (const raw of text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [text]) {
    const piece = raw.trim();
    if (!piece) continue;
    if (current && current.length + 1 + piece.length > MAX_CHUNK) { chunks.push(current); current = ""; }
    if (piece.length <= MAX_CHUNK) { current = current ? `${current} ${piece}` : piece; continue; }
    let rest = piece;
    while (rest.length > MAX_CHUNK) {
      let cut = rest.lastIndexOf(" ", MAX_CHUNK);
      if (cut < MAX_CHUNK * 0.4) cut = MAX_CHUNK;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    current = rest;
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

function scrollParagraph(el: HTMLElement) {
  const win = el.ownerDocument.defaultView;
  if (!win) return;
  const rect = el.getBoundingClientRect();
  if (rect.top >= 72 && rect.bottom <= win.innerHeight - 96) return;
  const reduce = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
}

export function ReaderNarration({ article, active }: { article: RefObject<HTMLElement | null>; active: boolean }) {
  const supported = useSyncExternalStore(noop, speechReady, () => false);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [index, setIndex] = useState(0);
  const [rateIndex, setRateIndex] = useState(1);
  const [error, setError] = useState("");
  const [live, setLive] = useState("");

  const paragraphsRef = useRef<Paragraph[]>([]);
  const contentRef = useRef<HTMLElement | null>(null);
  const highlightedRef = useRef<HTMLElement | null>(null);
  const runRef = useRef(0);
  const chunkRef = useRef(0);
  const engagedRef = useRef(false);
  const restartRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const rate = SPEEDS[rateIndex];

  const clearHighlight = useCallback(() => {
    highlightedRef.current?.removeAttribute("data-narration-active");
    highlightedRef.current = null;
  }, []);

  const applyHighlight = useCallback((el: HTMLElement | undefined) => {
    if (highlightedRef.current && highlightedRef.current !== el) highlightedRef.current.removeAttribute("data-narration-active");
    highlightedRef.current = el || null;
    if (el) { el.setAttribute("data-narration-active", "true"); scrollParagraph(el); }
  }, []);

  const cancelSpeech = useCallback(() => {
    runRef.current += 1;
    restartRef.current = false;
    if (engagedRef.current && speechReady()) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    }
  }, []);

  const finish = useCallback((message = "", err = "") => {
    engagedRef.current = false;
    clearHighlight();
    chunkRef.current = 0;
    setStatus("idle");
    setIndex(0);
    setError(err);
    if (message || err) setLive(err || message);
  }, [clearHighlight]);

  const stop = useCallback((announce = false, restoreFocus = false) => {
    cancelSpeech();
    finish(announce ? "Stopped" : "");
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [cancelSpeech, finish]);

  const speakFrom = useCallback((targetIndex: number, startChunk: number, speed: number) => {
    if (!speechReady()) return;
    const list = paragraphsRef.current;
    const item = list[targetIndex];
    if (!item) { stop(false); return; }
    const chunks = splitChunks(item.text);
    const chunk = Math.min(Math.max(0, startChunk), chunks.length - 1);
    const token = ++runRef.current;
    try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    engagedRef.current = true;
    restartRef.current = false;
    chunkRef.current = chunk;
    setIndex(targetIndex);
    setError("");
    setStatus("playing");
    applyHighlight(item.element);

    const utterance = new SpeechSynthesisUtterance(chunks[chunk]);
    utterance.rate = speed;
    utterance.onend = () => {
      if (runRef.current !== token) return;
      if (chunk + 1 < chunks.length) speakFrom(targetIndex, chunk + 1, speed);
      else if (targetIndex + 1 < list.length) speakFrom(targetIndex + 1, 0, speed);
      else finish("Finished reading article");
    };
    utterance.onerror = (event) => {
      if (runRef.current !== token || event.error === "canceled" || event.error === "interrupted") return;
      finish("", "Speech unavailable");
    };
    try { window.speechSynthesis.speak(utterance); } catch { finish("", "Speech unavailable"); }
  }, [applyHighlight, finish, stop]);

  useEffect(() => {
    if (!supported) return;
    if (!active) { stop(false); return; }
    const root = article.current;
    if (!root) return;
    const sync = (force: boolean) => {
      const next = root.querySelector<HTMLElement>(".reader-content");
      if (!force && next === contentRef.current) return;
      if (contentRef.current && next !== contentRef.current) stop(false);
      contentRef.current = next;
      const list = collectParagraphs(root);
      paragraphsRef.current = list;
      setTotal(list.length);
    };
    sync(true);
    const observer = new MutationObserver(() => sync(false));
    observer.observe(root, { childList: true, subtree: true });
    const onPageHide = () => stop(false);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      observer.disconnect();
      window.removeEventListener("pagehide", onPageHide);
      stop(false);
    };
  }, [active, article, stop, supported]);

  if (!supported || total === 0) return null;

  const start = () => {
    const list = collectParagraphs(article.current);
    paragraphsRef.current = list;
    setTotal(list.length);
    if (!list.length) return;
    setLive(`Playing paragraph 1 of ${list.length}`);
    speakFrom(0, 0, rate);
    requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
  };

  const togglePlayback = () => {
    const synth = window.speechSynthesis;
    if (status === "playing") {
      try { synth.pause(); } catch { /* noop */ }
      setStatus("paused");
      setLive(`Paused at paragraph ${index + 1} of ${total}`);
      return;
    }
    if (restartRef.current || (!synth.speaking && !synth.paused && !synth.pending)) speakFrom(index, chunkRef.current, rate);
    else { try { synth.resume(); setStatus("playing"); } catch { speakFrom(index, chunkRef.current, rate); } }
    setLive(`Playing paragraph ${index + 1} of ${total}`);
  };

  const step = (delta: -1 | 1) => {
    const next = Math.min(total - 1, Math.max(0, index + delta));
    if (next === index) return;
    if (status === "playing") speakFrom(next, 0, rate);
    else {
      cancelSpeech();
      restartRef.current = true;
      chunkRef.current = 0;
      setIndex(next);
      applyHighlight(paragraphsRef.current[next]?.element);
    }
    setLive(`Paragraph ${next + 1} of ${total}`);
  };

  const cycleSpeed = () => {
    const nextIndex = (rateIndex + 1) % SPEEDS.length;
    const nextRate = SPEEDS[nextIndex];
    setRateIndex(nextIndex);
    setLive(`Speed ${nextRate}x`);
    if (status === "playing") speakFrom(index, chunkRef.current, nextRate);
    else restartRef.current = true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    stop(true, true);
  };

  return (
    <div className="reader-narration">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{live}</span>
      {status === "idle" ? (
        <button ref={triggerRef} type="button" className="reader-narration-trigger" aria-label={error ? `Listen to article (${error})` : "Listen to article"} onClick={start}>
          <Headphones size={16} aria-hidden="true" />
          <span>{error || "Listen"}</span>
        </button>
      ) : (
        <div className="reader-narration-bar" role="region" aria-label="Article narration" onKeyDown={onKeyDown}>
          <button type="button" className="reader-narration-btn" aria-label="Previous paragraph" disabled={index <= 0} onClick={() => step(-1)}>
            <SkipBack size={16} aria-hidden="true" />
          </button>
          <button ref={toggleRef} type="button" className="reader-narration-btn is-primary" aria-label={status === "playing" ? "Pause" : "Play"} onClick={togglePlayback}>
            {status === "playing" ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
          <button type="button" className="reader-narration-btn" aria-label="Next paragraph" disabled={index >= total - 1} onClick={() => step(1)}>
            <SkipForward size={16} aria-hidden="true" />
          </button>
          <span className="reader-narration-count" aria-hidden="true">{`${index + 1}/${total}`}</span>
          <button type="button" className="reader-narration-speed" aria-label={`Playback speed ${rate}x, change speed`} onClick={cycleSpeed}>{`${rate}×`}</button>
          <button type="button" className="reader-narration-btn" aria-label="Stop" onClick={() => stop(true, true)}>
            <Square size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
