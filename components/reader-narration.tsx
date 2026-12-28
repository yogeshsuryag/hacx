"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import { Headphones, Pause, Play, RotateCw, SkipBack, SkipForward, Square, X } from "lucide-react";
import "./reader-narration.css";

type Paragraph = { element: HTMLElement; text: string };
type Status = "idle" | "playing" | "paused";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const MAX_CHUNK = 260;
const SEEK_DEBOUNCE_MS = 120;
const BLOCKS = "p,h1,h2,h3,h4,h5,h6,blockquote,li,figcaption";
const EXCLUDED_SEL = ".reader-narration,.reader-byline,.reader-error,.article-skeleton,.reader-end,.sr-only,.visually-hidden,.reader-outline,.reader-progress,.reader-aa-wrap,.article-toprow,.post-sheet";
const IGNORED_MUTATION_SEL = ".reader-narration,.reader-end,.post-sheet,.reader-error,.article-skeleton";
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

function readVisibleText(node: Node, win: Window | null, skipBlocks = false): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as Element;
  if (el.tagName === "BR") return " ";
  if (isExcluded(el, win)) return "";
  if (skipBlocks && el.matches(BLOCKS)) return "";
  let out = "";
  for (let child = el.firstChild; child; child = child.nextSibling) out += readVisibleText(child, win, skipBlocks);
  return out;
}

function collectParagraphs(root: HTMLElement | null): Paragraph[] {
  if (!root || root.closest("[hidden],[aria-hidden='true'],[inert]")) return [];
  const win = root.ownerDocument.defaultView;
  if (isExcluded(root, win)) return [];
  const body = root.querySelector<HTMLElement>(".reader-content");
  if (!body) return [];
  const items: Paragraph[] = [];
  const add = (el: HTMLElement, skipBlocks = false) => {
    for (let cur: Element | null = el; cur && cur !== root; cur = cur.parentElement) {
      if (isExcluded(cur, win)) return;
    }
    const text = readVisibleText(el, win, skipBlocks).replace(/\s+/g, " ").trim();
    if (text) items.push({ element: el, text });
  };
  const title = root.querySelector<HTMLElement>(":scope > h1");
  if (title) add(title);
  const titleText = items[0]?.text;
  let checkedFirstH1 = false;
  for (const el of body.querySelectorAll<HTMLElement>(BLOCKS)) {
    const nested = (el.tagName === "BLOCKQUOTE" || el.tagName === "LI") && !!el.querySelector(BLOCKS);
    if (!checkedFirstH1 && el.tagName === "H1") {
      checkedFirstH1 = true;
      if (titleText && items.length === 1) {
        const text = readVisibleText(el, win).replace(/\s+/g, " ").trim();
        if (text === titleText) continue;
      }
    }
    add(el, nested);
  }
  return items;
}

function sameParagraphs(a: Paragraph[], b: Paragraph[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].element !== b[i].element || a[i].text !== b[i].text) return false;
  }
  return true;
}

function touchesArticleContent(mutations: MutationRecord[], root: HTMLElement): boolean {
  const title = root.querySelector(":scope > h1");
  for (const record of mutations) {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (!target || target === root) return true;
    if (target.closest(IGNORED_MUTATION_SEL)) continue;
    if (target.closest(".reader-content") || (title && (target === title || title.contains(target)))) return true;
  }
  return false;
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

function scrollParagraph(el: HTMLElement, bar: HTMLElement | null) {
  const win = el.ownerDocument.defaultView;
  if (!win) return;
  const rect = el.getBoundingClientRect();
  const topEdge = bar?.getBoundingClientRect().bottom ?? el.closest(".article-view")?.querySelector(".article-toprow")?.getBoundingClientRect().bottom ?? 72;
  const safeTop = Math.max(72, Math.ceil(topEdge) + 12);
  if (rect.top >= safeTop && rect.bottom <= win.innerHeight - 96) return;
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
  const seekTimerRef = useRef<number | null>(null);
  const scrubbingRef = useRef(false);
  const resumeAfterScrubRef = useRef(false);
  const statusRef = useRef<Status>("idle");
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
  const barRef = useRef<HTMLDivElement>(null);
  const rate = SPEEDS[rateIndex];
  const barOpen = status !== "idle";
  const progressPct = total > 1 ? (index / (total - 1)) * 100 : 100;

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const clearSeekTimer = useCallback(() => {
    if (seekTimerRef.current !== null) {
      window.clearTimeout(seekTimerRef.current);
      seekTimerRef.current = null;
    }
  }, []);

  const clearHighlight = useCallback(() => {
    highlightedRef.current?.removeAttribute("data-narration-active");
    highlightedRef.current = null;
  }, []);

  const applyHighlight = useCallback((el: HTMLElement | undefined) => {
    if (highlightedRef.current && highlightedRef.current !== el) highlightedRef.current.removeAttribute("data-narration-active");
    highlightedRef.current = el || null;
    if (el) { el.setAttribute("data-narration-active", "true"); scrollParagraph(el, barRef.current); }
  }, []);

  const cancelSpeech = useCallback(() => {
    clearSeekTimer();
    runRef.current += 1;
    restartRef.current = false;
    utteranceRef.current = null;
    if (engagedRef.current && speechReady()) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    }
  }, [clearSeekTimer]);

  const resetRefs = useCallback(() => {
    engagedRef.current = false;
    pausedRef.current = false;
    pausedAtRef.current = 0;
    scrubbingRef.current = false;
    resumeAfterScrubRef.current = false;
    indexRef.current = 0;
    chunkRef.current = 0;
    clearHighlight();
  }, [clearHighlight]);

  const finish = useCallback((message = "", err = "") => {
    clearSeekTimer();
    utteranceRef.current = null;
    resetRefs();
    statusRef.current = "idle";
    setStatus("idle");
    setIndex(0);
    setError(err);
    if (message || err) setLive(err || message);
  }, [clearSeekTimer, resetRefs]);

  const stop = useCallback((announce = false, restoreFocus = false) => {
    cancelSpeech();
    finish(announce ? "Stopped" : "");
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [cancelSpeech, finish]);

  const dismissError = useCallback((restoreFocus = false) => {
    setError("");
    setLive("");
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, []);

  const pauseForInterruption = useCallback((targetIndex: number, count: number, message: string) => {
    clearSeekTimer();
    pausedRef.current = true;
    restartRef.current = true;
    utteranceRef.current = null;
    statusRef.current = "paused";
    setStatus("paused");
    setLive(message || `Paused at paragraph ${targetIndex + 1} of ${count}`);
  }, [clearSeekTimer]);

  const speakFrom = useCallback(function speakFrom(targetIndex: number, startChunk: number, speed: number) => {
    if (!activeRef.current || !speechReady()) return;
    const list = paragraphsRef.current;
    const item = list[targetIndex];
    if (!item) { stop(false); return; }
    const chunks = splitChunks(item.text);
    const chunk = Math.min(Math.max(0, startChunk), chunks.length - 1);
    clearSeekTimer();
    const token = ++runRef.current;
    try { window.speechSynthesis.cancel(); } catch { /* noop */ }
    engagedRef.current = true;
    pausedRef.current = false;
    pausedAtRef.current = 0;
    restartRef.current = false;
    indexRef.current = targetIndex;
    chunkRef.current = chunk;
    lastSpeakAtRef.current = Date.now();
    statusRef.current = "playing";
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
        if (pausedRef.current) {
          restartRef.current = true;
          utteranceRef.current = null;
          return;
        }
        pauseForInterruption(targetIndex, list.length, `Playback interrupted, paused at paragraph ${targetIndex + 1} of ${list.length}`);
        return;
      }
      finish("", "Speech unavailable");
    };
    try { window.speechSynthesis.speak(utterance); } catch { finish("", "Speech unavailable"); }
  }, [applyHighlight, clearSeekTimer, finish, pauseForInterruption, stop]);

  useEffect(() => {
    activeRef.current = active;
    if (!supported) return;
    if (!active) {
      cancelSpeech();
      resetRefs();
      contentRef.current = null;
      statusRef.current = "idle";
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
      const list = collectParagraphs(root);
      const changed = next !== contentRef.current || !sameParagraphs(paragraphsRef.current, list);
      if (!force && !changed) return;
      if (contentRef.current && changed) {
        cancelSpeech();
        resetRefs();
        statusRef.current = "idle";
        setStatus("idle");
        setIndex(0);
        setError("");
      } else if (force && !engagedRef.current) {
        statusRef.current = "idle";
        setStatus("idle");
        setIndex(0);
        setError("");
      }
      contentRef.current = next;
      paragraphsRef.current = list;
      setTotal(list.length);
    };
    const initFrame = requestAnimationFrame(() => sync(true));
    const observer = new MutationObserver((mutations) => {
      if (!touchesArticleContent(mutations, root)) return;
      sync(false);
    });
    observer.observe(root, { childList: true, subtree: true });
    const onPageHide = () => {
      cancelSpeech();
      resetRefs();
      statusRef.current = "idle";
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
      statusRef.current = "idle";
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

  const onTriggerClick = () => {
    if (barOpen) stop(true, true);
    else start();
  };

  const togglePlayback = () => {
    const synth = window.speechSynthesis;
    if (status === "playing") {
      clearSeekTimer();
      pausedRef.current = true;
      pausedAtRef.current = Date.now();
      try { synth.pause(); } catch { restartRef.current = true; }
      statusRef.current = "paused";
      setStatus("paused");
      setLive(`Paused at paragraph ${index + 1} of ${total}`);
      return;
    }
    const stalePause = pausedAtRef.current > 0 && Date.now() - pausedAtRef.current > 12000;
    if (restartRef.current || stalePause || !synth.paused || !synth.speaking) speakFrom(indexRef.current, chunkRef.current, rate);
    else {
      pausedRef.current = false;
      lastSpeakAtRef.current = Date.now();
      try {
        synth.resume();
        statusRef.current = "playing";
        setStatus("playing");
      } catch {
        speakFrom(indexRef.current, chunkRef.current, rate);
      }
    }
    setLive(`Playing paragraph ${indexRef.current + 1} of ${total}`);
  };

  const previewAt = (next: number, keepPaused: boolean) => {
    cancelSpeech();
    if (keepPaused) pausedRef.current = true;
    restartRef.current = true;
    indexRef.current = next;
    chunkRef.current = 0;
    setIndex(next);
    const target = paragraphsRef.current[next]?.element;
    if (target?.isConnected) applyHighlight(target);
  };

  const seekTo = (rawIndex: number, button?: HTMLButtonElement) => {
    const next = Math.min(total - 1, Math.max(0, rawIndex));
    if (next === indexRef.current) return;
    const hitsEdge = next === 0 || next === total - 1;
    if (statusRef.current === "playing") speakFrom(next, 0, rate);
    else previewAt(next, true);
    setLive(`Paragraph ${next + 1} of ${total}`);
    if (button && hitsEdge && document.activeElement === button) {
      requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
    }
  };

  const onSeekChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = Math.min(total - 1, Math.max(0, Number(event.currentTarget.value) - 1));
    if (Number.isNaN(next) || next === indexRef.current) return;
    if (statusRef.current === "playing") {
      previewAt(next, false);
      if (!scrubbingRef.current) {
        seekTimerRef.current = window.setTimeout(() => {
          seekTimerRef.current = null;
          if (activeRef.current && statusRef.current === "playing") speakFrom(indexRef.current, 0, rate);
        }, SEEK_DEBOUNCE_MS);
      }
    } else {
      previewAt(next, true);
    }
    setLive(`Paragraph ${next + 1} of ${total}`);
  };

  const onSeekStart = () => {
    scrubbingRef.current = true;
    resumeAfterScrubRef.current = statusRef.current === "playing";
  };

  const onSeekEnd = () => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    const shouldResume = resumeAfterScrubRef.current && statusRef.current === "playing";
    resumeAfterScrubRef.current = false;
    if (shouldResume && restartRef.current) speakFrom(indexRef.current, 0, rate);
  };

  const cycleSpeed = () => {
    const nextIndex = (rateIndex + 1) % SPEEDS.length;
    const nextRate = SPEEDS[nextIndex];
    setRateIndex(nextIndex);
    setLive(`Speed ${nextRate}x`);
    if (statusRef.current === "playing") speakFrom(indexRef.current, chunkRef.current, nextRate);
    else restartRef.current = true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    if (barOpen) stop(true, true);
    else dismissError(true);
  };

  return (
    <div className="reader-narration">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{live}</span>
      <button
        ref={triggerRef}
        type="button"
        className="reader-narration-trigger"
        aria-label={barOpen ? "Stop listening" : "Listen to article"}
        aria-pressed={barOpen}
        data-active={barOpen || undefined}
        onClick={onTriggerClick}
      >
        <Headphones size={17} aria-hidden="true" />
        <span className="reader-narration-label">Listen</span>
      </button>
      {barOpen && (
        <div ref={barRef} className="reader-narration-bar" role="region" aria-label="Article narration" onKeyDown={onKeyDown}>
          <div className="reader-narration-inner">
            <button type="button" className="reader-narration-btn" aria-label="Previous paragraph" disabled={index <= 0} onClick={e => seekTo(index - 1, e.currentTarget)}>
              <SkipBack size={16} aria-hidden="true" />
            </button>
            <button ref={toggleRef} type="button" className="reader-narration-btn is-primary" aria-label={status === "playing" ? "Pause" : "Resume"} onClick={togglePlayback}>
              {status === "playing" ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </button>
            <button type="button" className="reader-narration-btn" aria-label="Next paragraph" disabled={index >= total - 1} onClick={e => seekTo(index + 1, e.currentTarget)}>
              <SkipForward size={16} aria-hidden="true" />
            </button>
            {total > 1 && (
              <div className="reader-narration-seek-wrap">
                <input
                  type="range"
                  className="reader-narration-seek"
                  min={1}
                  max={total}
                  step={1}
                  value={index + 1}
                  aria-label="Seek paragraph"
                  aria-valuetext={`Paragraph ${index + 1} of ${total}`}
                  style={{ "--narration-progress": `${progressPct}%` } as CSSProperties}
                  onPointerDown={onSeekStart}
                  onPointerUp={onSeekEnd}
                  onPointerCancel={onSeekEnd}
                  onBlur={onSeekEnd}
                  onChange={onSeekChange}
                />
              </div>
            )}
            <span className="reader-narration-count" aria-hidden="true">{`${index + 1}/${total}`}</span>
            <button type="button" className="reader-narration-speed" aria-label={`Playback speed ${rate}x, change speed`} onClick={cycleSpeed}>{`${rate}×`}</button>
            <button type="button" className="reader-narration-btn" aria-label="Stop" onClick={() => stop(true, true)}>
              <Square size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {!barOpen && error && (
        <div className="reader-narration-bar" role="alert" onKeyDown={onKeyDown}>
          <div className="reader-narration-inner reader-narration-error-inner">
            <span className="reader-narration-error-text">{error}</span>
            <div className="reader-narration-error-actions">
              <button type="button" className="reader-narration-retry" onClick={start}>
                <RotateCw size={14} aria-hidden="true" />
                <span>Retry</span>
              </button>
              <button type="button" className="reader-narration-btn" aria-label="Dismiss narration error" onClick={() => dismissError(true)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
