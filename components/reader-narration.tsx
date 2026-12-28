"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import { Headphones, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import "./reader-narration.css";

type Paragraph = { element: HTMLElement; text: string };
type Status = "idle" | "playing" | "paused";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const MAX_CHUNK = 260;
const BLOCKS = "p,h1,h2,h3,h4,blockquote,li,figcaption";
const EXCLUDED_SEL = ".reader-narration,.reader-byline,.reader-error,.article-skeleton,.reader-end,.sr-only,.visually-hidden,.reader-outline,.reader-progress,.reader-aa-wrap,.article-toprow,.post-sheet";
const EXCLUDED_TAGS = new Set([
  "BUTTON", "INPUT", "SELECT", "TEXTAREA", "OPTION", "LABEL", "FORM", "NAV", "ASIDE", "FOOTER", "DIALOG", "MENU",
  "MENUITEM", "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "IFRAME", "OBJECT", "AUDIO", "VIDEO", "CANVAS", "PRE",
]);
const CONTROL_ROLES = new Set([
  "button", "checkbox", "combobox", "dialog", "listbox", "menu", "menubar", "menuitem", "navigation", "progressbar",
  "radio", "search", "slider", "spinbutton", "status", "switch", "tab", "tablist", "toolbar", "tooltip", "alert",
]);
const noop = () => () => {};
const speechReady = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

function isExcluded(el: Element, win: Window | null): boolean {
  if (EXCLUDED_TAGS.has(el.tagName) || el.matches(EXCLUDED_SEL)) return true;
  if (el.tagName === "DETAILS" && !el.hasAttribute("open")) return true;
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
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const runRef = useRef(0);
  const indexRef = useRef(0);
  const chunkRef = useRef(0);
  const activeRef = useRef(active);
  const pausedRef = useRef(false);
  const engagedRef = useRef(false);
  const restartRef = useRef(false);
  const lastSpeakAtRef = useRef(0);
  const pausedAtRef = useRef(0);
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
    utteranceRef.current = null;
    if (engagedRef.current && speechReady()) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    }
  }, []);

  const resetRefs = useCallback(() => {
    engagedRef.current = false;
    pausedRef.current = false;
    pausedAtRef.current = 0;
    indexRef.current = 0;
    chunkRef.current = 0;
    clearHighlight();
  }, [clearHighlight]);

  const finish = useCallback((message = "", err = "") => {
    utteranceRef.current = null;
    resetRefs();
    setStatus("idle");
    setIndex(0);
    setError(err);
    if (message || err) setLive(err || message);
  }, [resetRefs]);

  const stop = useCallback((announce = false, restoreFocus = false) => {
    cancelSpeech();
    finish(announce ? "Stopped" : "");
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [cancelSpeech, finish]);

  const pauseForInterruption = useCallback((targetIndex: number, count: number, message: string) => {
    pausedRef.current = true;
    restartRef.current = true;
    utteranceRef.current = null;
    setStatus("paused");
    setLive(message || `Paused at paragraph ${targetIndex + 1} of ${count}`);
  }, []);

  const speakFrom = useCallback((targetIndex: number, startChunk: number, speed: number) => {
    if (!activeRef.current || !speechReady()) return;
    const list = paragraphsRef.current;
    const item = list[targetIndex];
    if (!item) { stop(false); return; }
    const chunks = splitChunks(item.text);
    const chunk = Math.min(Math.max(0, startChunk), chunks.length - 1);
    const token = ++runRef.current;
    try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    engagedRef.current = true;
    pausedRef.current = false;
    pausedAtRef.current = 0;
    restartRef.current = false;
    indexRef.current = targetIndex;
    chunkRef.current = chunk;
    lastSpeakAtRef.current = Date.now();
    setIndex(targetIndex);
    setError("");
    setStatus("playing");
    applyHighlight(item.element);

    const utterance = new SpeechSynthesisUtterance(chunks[chunk]);
    utterance.rate = speed;
    utteranceRef.current = utterance;
    utterance.onpause = () => {
      if (runRef.current !== token || pausedRef.current) return;
      pauseForInterruption(targetIndex, list.length, `Playback paused at paragraph ${targetIndex + 1} of ${list.length}`);
    };
    utterance.onend = () => {
      if (runRef.current !== token) return;
      if (pausedRef.current) {
        if (chunk + 1 < chunks.length) chunkRef.current = chunk + 1;
        else if (targetIndex + 1 < list.length) {
          indexRef.current = targetIndex + 1;
          chunkRef.current = 0;
          setIndex(targetIndex + 1);
          applyHighlight(list[targetIndex + 1]?.element);
        }
        restartRef.current = true;
        utteranceRef.current = null;
        return;
      }
      if (chunk + 1 < chunks.length) speakFrom(targetIndex, chunk + 1, speed);
      else if (targetIndex + 1 < list.length) speakFrom(targetIndex + 1, 0, speed);
      else finish("Finished reading article");
    };
    utterance.onerror = (event) => {
      if (runRef.current !== token) return;
      if (event.error === "canceled" || event.error === "interrupted") {
        pauseForInterruption(targetIndex, list.length, `Playback interrupted, paused at paragraph ${targetIndex + 1} of ${list.length}`);
        return;
      }
      finish("", "Speech unavailable");
    };
    try { window.speechSynthesis.speak(utterance); } catch { finish("", "Speech unavailable"); }
  }, [applyHighlight, finish, pauseForInterruption, stop]);

  useEffect(() => {
    activeRef.current = active;
    if (!supported) return;
    if (!active) {
      cancelSpeech();
      resetRefs();
      contentRef.current = null;
      const frame = requestAnimationFrame(() => {
        paragraphsRef.current = [];
        setTotal(0);
        setStatus("idle");
        setIndex(0);
        setError("");
        setLive("");
      });
      return () => cancelAnimationFrame(frame);
    }
    const root = article.current;
    if (!root) return;
    let disposed = false;
    const sync = (force: boolean) => {
      if (disposed) return;
      const next = root.querySelector<HTMLElement>(".reader-content");
      if (!force && next === contentRef.current) return;
      if (contentRef.current && next !== contentRef.current) {
        cancelSpeech();
        resetRefs();
        setStatus("idle");
        setIndex(0);
        setError("");
      } else if (force && !engagedRef.current) {
        setStatus("idle");
        setIndex(0);
        setError("");
      }
      contentRef.current = next;
      const list = collectParagraphs(root);
      paragraphsRef.current = list;
      setTotal(list.length);
    };
    const initFrame = requestAnimationFrame(() => sync(true));
    const observer = new MutationObserver(() => sync(false));
    observer.observe(root, { childList: true, subtree: true });
    const onPageHide = () => {
      cancelSpeech();
      resetRefs();
      if (!disposed) { setStatus("idle"); setIndex(0); setError(""); }
    };
    const onVisibility = () => {
      if (document.hidden || !engagedRef.current || pausedRef.current || !speechReady()) return;
      const synth = window.speechSynthesis;
      if (Date.now() - lastSpeakAtRef.current > 600 && !synth.speaking && !synth.pending) {
        pauseForInterruption(indexRef.current, paragraphsRef.current.length || 1, "Playback interrupted, paused");
      }
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      cancelAnimationFrame(initFrame);
      observer.disconnect();
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      contentRef.current = null;
      cancelSpeech();
      resetRefs();
    };
  }, [active, article, cancelSpeech, pauseForInterruption, resetRefs, supported]);

  if (!supported || total === 0) return null;

  const start = () => {
    if (!activeRef.current) return;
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
      pausedRef.current = true;
      pausedAtRef.current = Date.now();
      try { synth.pause(); } catch { restartRef.current = true; }
      setStatus("paused");
      setLive(`Paused at paragraph ${index + 1} of ${total}`);
      return;
    }
    const stalePause = pausedAtRef.current > 0 && Date.now() - pausedAtRef.current > 12000;
    if (restartRef.current || stalePause || !synth.paused || !synth.speaking) speakFrom(indexRef.current, chunkRef.current, rate);
    else {
      pausedRef.current = false;
      lastSpeakAtRef.current = Date.now();
      try { synth.resume(); setStatus("playing"); } catch { speakFrom(indexRef.current, chunkRef.current, rate); }
    }
    setLive(`Playing paragraph ${indexRef.current + 1} of ${total}`);
  };

  const step = (delta: -1 | 1, button: HTMLButtonElement) => {
    const next = Math.min(total - 1, Math.max(0, index + delta));
    if (next === index) return;
    const hitsEdge = next === 0 || next === total - 1;
    if (status === "playing") speakFrom(next, 0, rate);
    else {
      cancelSpeech();
      restartRef.current = true;
      indexRef.current = next;
      chunkRef.current = 0;
      setIndex(next);
      const target = paragraphsRef.current[next]?.element;
      if (target?.isConnected) applyHighlight(target);
    }
    setLive(`Paragraph ${next + 1} of ${total}`);
    if (hitsEdge && document.activeElement === button) requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
  };

  const cycleSpeed = () => {
    const nextIndex = (rateIndex + 1) % SPEEDS.length;
    const nextRate = SPEEDS[nextIndex];
    setRateIndex(nextIndex);
    setLive(`Speed ${nextRate}x`);
    if (status === "playing") speakFrom(indexRef.current, chunkRef.current, nextRate);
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
          <button type="button" className="reader-narration-btn" aria-label="Previous paragraph" disabled={index <= 0} onClick={e => step(-1, e.currentTarget)}>
            <SkipBack size={16} aria-hidden="true" />
          </button>
          <button ref={toggleRef} type="button" className="reader-narration-btn is-primary" aria-label={status === "playing" ? "Pause" : "Play"} onClick={togglePlayback}>
            {status === "playing" ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
          <button type="button" className="reader-narration-btn" aria-label="Next paragraph" disabled={index >= total - 1} onClick={e => step(1, e.currentTarget)}>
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
