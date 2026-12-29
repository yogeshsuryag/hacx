"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Bookmark, Check, ExternalLink, Pencil, Quote, Trash2, X } from "lucide-react";
import { QuoteCard } from "@/components/quote-card";
import {
  addHighlight,
  anchorFromSelection,
  cleanArticleAuthor,
  findContentRoot,
  highlightsStorageKey,
  jumpToHighlight,
  parseHighlights,
  removeHighlight,
  safeHighlightUrl,
  selectionBarPosition,
  storyHighlights,
  syncArticleHighlights,
  updateHighlightNote,
  type HighlightAnchor,
  type ReaderHighlight,
  type SelectionRect,
} from "@/lib/reader-highlights";
import "./reader-highlights.css";

type QuoteDraft = { text: string; sourceTitle: string; url?: string; author?: string };
type ReturnFocus = { kind: "selection" } | { kind: "library"; highlightId: string } | null;
type SelectionPill = { anchor: HighlightAnchor; rect: SelectionRect; firstTop: number; lastBottom: number; left: number; top: number };

const DEFAULT_BAR_WIDTH = 216;
const DEFAULT_BAR_HEIGHT = 52;

function isCoarsePointer(): boolean {
  try {
    return typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

function viewportMetrics(headerRef?: RefObject<HTMLElement | null>) {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  const headerBottom = Math.max(0, headerRef?.current?.getBoundingClientRect().bottom ?? headerRef?.current?.offsetHeight ?? 56);
  return {
    viewportWidth: vv?.width ?? window.innerWidth,
    viewportHeight: vv?.height ?? window.innerHeight,
    offsetLeft: vv?.offsetLeft ?? 0,
    offsetTop: vv?.offsetTop ?? 0,
    headerBottom,
    coarse: isCoarsePointer(),
  };
}

const EMPTY_HIGHLIGHTS: ReaderHighlight[] = [];
const highlightCache = new Map<string, { raw: string | null; items: ReaderHighlight[] }>();
const highlightListeners = new Map<string, Set<() => void>>();

function readRawHighlights(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parseRawHighlights(raw: string | null): ReaderHighlight[] {
  if (!raw) return EMPTY_HIGHLIGHTS;
  try {
    return parseHighlights(JSON.parse(raw));
  } catch {
    return EMPTY_HIGHLIGHTS;
  }
}

function getEmptyHighlights(): ReaderHighlight[] {
  return EMPTY_HIGHLIGHTS;
}

function notifyHighlights(key: string) {
  highlightListeners.get(key)?.forEach(listener => listener());
}

function useAccountHighlights(owner?: string | null) {
  const key = highlightsStorageKey(owner);
  const subscribe = useCallback((onStoreChange: () => void) => {
    const listeners = highlightListeners.get(key) ?? new Set<() => void>();
    highlightListeners.set(key, listeners);
    listeners.add(onStoreChange);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) onStoreChange();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(onStoreChange);
      if (listeners.size === 0) {
        highlightListeners.delete(key);
        highlightCache.delete(key);
      }
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);
  const getSnapshot = useCallback(() => {
    const raw = readRawHighlights(key);
    const cached = highlightCache.get(key);
    if (cached && cached.raw === raw) return cached.items;
    const items = parseRawHighlights(raw);
    highlightCache.set(key, { raw, items });
    return items;
  }, [key]);
  const items = useSyncExternalStore(subscribe, getSnapshot, getEmptyHighlights);
  const commit = useCallback((next: ReaderHighlight[]) => {
    highlightCache.set(key, { raw: readRawHighlights(key), items: next });
    notifyHighlights(key);
  }, [key]);
  return { key, items, commit };
}

function focusByDataAttr(root: HTMLElement | null, attr: string, value: string): boolean {
  if (!root) return false;
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(`[data-${attr}]`));
  const match = nodes.find(el => el.getAttribute(`data-${attr}`) === value);
  if (!match) return false;
  match.focus({ preventScroll: true });
  return true;
}

export function HighlightsLibrary({
  owner,
  storyId,
  onJump,
  onQuote,
  onClose,
  initialFocusId,
}: {
  owner?: string | null;
  storyId?: number;
  onJump?: (h: ReaderHighlight) => void;
  onQuote?: (h: ReaderHighlight) => void;
  onClose?: () => void;
  initialFocusId?: string | null;
}) {
  const { key, items, commit } = useAccountHighlights(owner);
  const scope = `${key}:${storyId ?? "all"}`;
  const visible = useMemo(() => (storyId ? storyHighlights(items, storyId) : items), [items, storyId]);
  const [edit, setEdit] = useState<{ scope: string; id: string; draft: string } | null>(null);
  const [confirm, setConfirm] = useState<{ scope: string; id: string } | null>(null);
  const [feedback, setFeedback] = useState<{ scope: string; status: string; error: string }>({ scope, status: "", error: "" });
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const restoreIdRef = useRef<{ attr: string; value: string } | null>(null);
  const appliedInitialFocusRef = useRef<string | null>(null);

  const editing = edit?.scope === scope ? edit : null;
  const editingId = editing?.id ?? null;
  const confirmId = confirm?.scope === scope ? confirm.id : null;
  const status = feedback.scope === scope ? feedback.status : "";
  const error = feedback.scope === scope ? feedback.error : "";

  const setStatus = (next: string) => setFeedback({ scope, status: next, error: "" });
  const setError = (next: string) => setFeedback({ scope, status: "", error: next });

  useEffect(() => {
    if (!initialFocusId || appliedInitialFocusRef.current === initialFocusId) return;
    if (visible.length === 0) return;
    appliedInitialFocusRef.current = initialFocusId;
    if (!focusByDataAttr(panelRef.current, "rh-quote-id", initialFocusId)) {
      closeBtnRef.current?.focus({ preventScroll: true });
    }
  }, [initialFocusId, visible]);

  useEffect(() => {
    if (editingId && noteInputRef.current) {
      noteInputRef.current.focus({ preventScroll: true });
      noteInputRef.current.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (confirmId) {
      focusByDataAttr(panelRef.current, "rh-confirm-cancel-id", confirmId);
      return;
    }
    const target = restoreIdRef.current;
    if (target) {
      restoreIdRef.current = null;
      if (!focusByDataAttr(panelRef.current, target.attr, target.value)) {
        closeBtnRef.current?.focus({ preventScroll: true });
      }
    }
  }, [editingId, confirmId, visible.length]);

  const cancelEdit = (id: string) => {
    restoreIdRef.current = { attr: "rh-note-id", value: id };
    setEdit(null);
  };
  const cancelConfirm = (id: string) => {
    restoreIdRef.current = { attr: "rh-remove-id", value: id };
    setConfirm(null);
  };
  const saveNote = (id: string) => {
    if (!editing) return;
    const res = updateHighlightNote(owner, id, editing.draft);
    if (!res.ok) return setError("Could not save note on this device.");
    commit(res.items);
    restoreIdRef.current = { attr: "rh-note-id", value: id };
    setEdit(null);
    setStatus("Note saved.");
  };
  const confirmRemove = (id: string) => {
    const idx = visible.findIndex(item => item.id === id);
    const neighbor = visible[idx + 1] ?? visible[idx - 1];
    const res = removeHighlight(owner, id);
    if (!res.ok) return setError("Could not remove highlight on this device.");
    commit(res.items);
    restoreIdRef.current = neighbor ? { attr: "rh-row-action-id", value: neighbor.id } : null;
    setConfirm(null);
    setStatus("Highlight removed.");
    if (!neighbor) requestAnimationFrame(() => closeBtnRef.current?.focus({ preventScroll: true }));
  };

  return (
    <div
      ref={panelRef}
      className="rh-panel"
      tabIndex={-1}
      onKeyDown={e => {
        if (e.key !== "Escape") return;
        if (editing) { e.preventDefault(); e.stopPropagation(); cancelEdit(editing.id); return; }
        if (confirmId) { e.preventDefault(); e.stopPropagation(); cancelConfirm(confirmId); return; }
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }}
    >
      <header className="rh-head">
        <h2>Highlights{visible.length > 0 && <span className="rh-count">{visible.length}</span>}</h2>
        {onClose && (
          <button ref={closeBtnRef} type="button" className="rh-icon-btn" aria-label="Close highlights" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </header>
      {error && <p className="rh-error" role="alert">{error}</p>}
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      {visible.length === 0 ? (
        <div className="rh-empty"><Bookmark size={24} aria-hidden="true" /><span>No highlights</span></div>
      ) : (
        <ul className="rh-list" role="list">
          {visible.map(item => (
            <li key={item.id} className="rh-row">
              {!storyId && item.title && <div className="rh-title">{item.title}</div>}
              <blockquote className="rh-quote">{item.anchor.exact}</blockquote>
              {editing?.id === item.id ? (
                <form className="rh-editor" onSubmit={e => { e.preventDefault(); saveNote(item.id); }}>
                  <textarea
                    ref={noteInputRef}
                    value={editing.draft}
                    maxLength={2000}
                    rows={3}
                    aria-label="Highlight note"
                    placeholder="Add note"
                    onChange={e => setEdit({ scope, id: item.id, draft: e.target.value })}
                  />
                  <div className="rh-editor-actions">
                    <button type="button" className="rh-btn" onClick={() => cancelEdit(item.id)}>Cancel</button>
                    <button type="submit" className="rh-btn rh-btn-primary"><Check size={14} aria-hidden="true" />Save</button>
                  </div>
                </form>
              ) : item.note && <p className="rh-note">{item.note}</p>}
              <div className="rh-actions">
                {onJump ? (
                  <button type="button" className="rh-action" data-rh-row-action-id={item.id} onClick={() => onJump(item)}>
                    <ArrowUpRight size={14} aria-hidden="true" />Jump
                  </button>
                ) : item.url && (
                  <a className="rh-action" data-rh-row-action-id={item.id} href={item.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />Source
                  </a>
                )}
                {onQuote && (
                  <button type="button" className="rh-action" data-rh-quote-id={item.id} data-rh-row-action-id={!onJump && !item.url ? item.id : undefined} onClick={() => onQuote(item)}>
                    <Quote size={14} aria-hidden="true" />Quote
                  </button>
                )}
                <button
                  type="button"
                  className="rh-action"
                  data-rh-note-id={item.id}
                  onClick={() => { setConfirm(null); setFeedback({ scope, status: "", error: "" }); setEdit({ scope, id: item.id, draft: item.note }); }}
                >
                  <Pencil size={14} aria-hidden="true" />{item.note ? "Edit" : "Note"}
                </button>
                {confirmId === item.id ? (
                  <span className="rh-confirm">
                    <button type="button" className="rh-action rh-danger" onClick={() => confirmRemove(item.id)}>Remove</button>
                    <button type="button" className="rh-action" data-rh-confirm-cancel-id={item.id} onClick={() => cancelConfirm(item.id)}>Cancel</button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="rh-action rh-danger"
                    data-rh-remove-id={item.id}
                    aria-label="Remove highlight"
                    onClick={() => { setEdit(null); setFeedback({ scope, status: "", error: "" }); setConfirm({ scope, id: item.id }); }}
                  >
                    <Trash2 size={14} aria-hidden="true" />Remove
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HighlightsDialog({
  owner,
  storyId,
  initialFocusId,
  onJump,
  onQuote,
  onClose,
}: {
  owner?: string | null;
  storyId: number;
  initialFocusId: string | null;
  onJump: (h: ReaderHighlight) => void;
  onQuote: (h: ReaderHighlight) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropDownRef = useRef(false);

  useLayoutEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (!el.open) el.showModal();
    if (!initialFocusId && !el.contains(document.activeElement)) {
      const target = el.querySelector<HTMLElement>(".rh-icon-btn") ?? el.querySelector<HTMLElement>(".rh-panel");
      target?.focus({ preventScroll: true });
    }
    return () => {
      if (el.open) el.close();
    };
  }, [initialFocusId]);

  return createPortal(
    <dialog
      ref={dialogRef}
      className="rh-dialog"
      aria-label="Highlights"
      onCancel={e => { e.preventDefault(); onClose(); }}
      onPointerDown={e => { backdropDownRef.current = e.target === dialogRef.current; }}
      onClick={e => {
        const shouldClose = backdropDownRef.current && e.target === dialogRef.current;
        backdropDownRef.current = false;
        if (shouldClose) onClose();
      }}
    >
      <HighlightsLibrary
        owner={owner}
        storyId={storyId}
        initialFocusId={initialFocusId}
        onJump={onJump}
        onQuote={onQuote}
        onClose={onClose}
      />
    </dialog>,
    document.body,
  );
}

type ReaderHighlightsProps = {
  storyId: number;
  title: string;
  url?: string;
  author?: string;
  articleRef: RefObject<HTMLElement | null>;
  headerRef?: RefObject<HTMLElement | null>;
  owner?: string | null;
  active?: boolean;
};

export function ReaderHighlights(props: ReaderHighlightsProps) {
  const active = props.active ?? true;
  const resetKey = `${highlightsStorageKey(props.owner)}:${props.storyId}:${active ? "1" : "0"}`;
  return <ReaderHighlightsContent key={resetKey} {...props} active={active} />;
}

function ReaderHighlightsContent({
  storyId,
  title,
  url,
  author,
  articleRef,
  headerRef,
  owner,
  active = true,
}: ReaderHighlightsProps) {
  const { items, commit } = useAccountHighlights(owner);
  const current = useMemo(() => storyHighlights(items, storyId), [items, storyId]);
  const [open, setOpen] = useState(false);
  const [quoteDraft, setQuoteDraft] = useState<QuoteDraft | null>(null);
  const [libraryFocusId, setLibraryFocusId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pill, setPill] = useState<SelectionPill | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<ReturnFocus>(null);
  const interactingRef = useRef(false);
  const interactTimerRef = useRef(0);
  const jumpRafRef = useRef(0);
  const focusRafRef = useRef(0);

  const cancelPending = useCallback(() => {
    window.clearTimeout(interactTimerRef.current);
    cancelAnimationFrame(jumpRafRef.current);
    cancelAnimationFrame(focusRafRef.current);
    interactingRef.current = false;
  }, []);

  useEffect(() => () => cancelPending(), [cancelPending]);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const sync = () => syncArticleHighlights(findContentRoot(articleRef.current), current);
    sync();
    const observed = articleRef.current;
    const observer = typeof MutationObserver !== "undefined" && observed
      ? new MutationObserver(() => {
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(sync);
        })
      : null;
    if (observer && observed) observer.observe(observed, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      syncArticleHighlights(null, []);
    };
  }, [active, articleRef, current]);

  useEffect(() => {
    if (!active || open || quoteDraft) return;
    let raf = 0;
    const readSelection = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (interactingRef.current) return;
        const bar = barRef.current;
        if (bar && bar.contains(document.activeElement)) return;
        const root = findContentRoot(articleRef.current);
        const found = root && anchorFromSelection(root, window.getSelection());
        if (!found) {
          setPill(null);
          return;
        }
        const metrics = viewportMetrics(headerRef);
        const pos = selectionBarPosition(found.rect, {
          ...metrics,
          barWidth: bar?.offsetWidth || DEFAULT_BAR_WIDTH,
          barHeight: bar?.offsetHeight || DEFAULT_BAR_HEIGHT,
          firstTop: found.firstTop,
          lastBottom: found.lastBottom,
        });
        setPill({ anchor: found.anchor, rect: found.rect, firstTop: found.firstTop, lastBottom: found.lastBottom, ...pos });
      });
    };

    const endInteract = () => {
      if (!interactingRef.current) return;
      window.clearTimeout(interactTimerRef.current);
      // Delay clearing so iOS synthetic click completes after touchend/pointerup collapses selection.
      interactTimerRef.current = window.setTimeout(() => {
        interactingRef.current = false;
        readSelection();
      }, 140);
    };

    const vv = window.visualViewport;
    document.addEventListener("selectionchange", readSelection);
    document.addEventListener("keyup", readSelection);
    document.addEventListener("touchend", readSelection, { passive: true });
    document.addEventListener("pointerup", endInteract, { passive: true });
    document.addEventListener("pointercancel", endInteract, { passive: true });
    document.addEventListener("touchend", endInteract, { passive: true });
    document.addEventListener("touchcancel", endInteract, { passive: true });
    window.addEventListener("scroll", readSelection, { passive: true });
    window.addEventListener("resize", readSelection, { passive: true });
    vv?.addEventListener("resize", readSelection);
    vv?.addEventListener("scroll", readSelection);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("selectionchange", readSelection);
      document.removeEventListener("keyup", readSelection);
      document.removeEventListener("touchend", readSelection);
      document.removeEventListener("pointerup", endInteract);
      document.removeEventListener("pointercancel", endInteract);
      document.removeEventListener("touchend", endInteract);
      document.removeEventListener("touchcancel", endInteract);
      window.removeEventListener("scroll", readSelection);
      window.removeEventListener("resize", readSelection);
      vv?.removeEventListener("resize", readSelection);
      vv?.removeEventListener("scroll", readSelection);
    };
  }, [active, open, quoteDraft, articleRef, headerRef]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!pill || !bar) return;
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    if (!width || !height) return;
    const next = selectionBarPosition(pill.rect, {
      ...viewportMetrics(headerRef),
      barWidth: width,
      barHeight: height,
      firstTop: pill.firstTop,
      lastBottom: pill.lastBottom,
    });
    if (Math.abs(next.left - pill.left) > 2 || Math.abs(next.top - pill.top) > 2) {
      setPill(cur => (cur ? { ...cur, ...next } : null));
    }
  }, [pill, headerRef]);

  const scheduleFocusTrigger = () => {
    cancelAnimationFrame(focusRafRef.current);
    focusRafRef.current = requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  const closeLibrary = () => {
    returnFocusRef.current = null;
    setLibraryFocusId(null);
    setOpen(false);
    scheduleFocusTrigger();
  };

  const saveSelection = () => {
    if (!pill) return;
    window.clearTimeout(interactTimerRef.current);
    interactingRef.current = false;
    const res = addHighlight(owner, { storyId, title, url: safeHighlightUrl(url), anchor: pill.anchor });
    if (!res.ok) {
      setError("Could not save highlight on this device.");
      return;
    }
    commit(res.items);
    setPill(null);
    setError("");
    window.getSelection()?.removeAllRanges();
    setStatus("Highlight saved.");
  };

  const openQuote = (text: string, sourceTitle: string, sourceUrl: string | undefined, returnTo: ReturnFocus) => {
    const quoteUrl = safeHighlightUrl(sourceUrl);
    const quoteAuthor = cleanArticleAuthor(author, quoteUrl);
    window.clearTimeout(interactTimerRef.current);
    interactingRef.current = false;
    returnFocusRef.current = returnTo;
    setError("");
    setPill(null);
    setQuoteDraft({
      text,
      sourceTitle,
      ...(quoteUrl ? { url: quoteUrl } : {}),
      ...(quoteAuthor ? { author: quoteAuthor } : {}),
    });
  };

  const quoteSelection = () => {
    if (!pill) return;
    const selectedText = pill.anchor.exact;
    window.getSelection()?.removeAllRanges();
    openQuote(selectedText, title, url, { kind: "selection" });
  };

  const handleQuoteSaved = (highlight: ReaderHighlight) => {
    setLibraryFocusId(null);
    setOpen(false);
    openQuote(highlight.anchor.exact, highlight.title || title, highlight.url || url, { kind: "library", highlightId: highlight.id });
  };

  const closeQuoteCard = () => {
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    setQuoteDraft(null);
    if (target?.kind === "library") {
      setLibraryFocusId(target.highlightId);
      setOpen(true);
      return;
    }
    scheduleFocusTrigger();
  };

  const handleJump = (highlight: ReaderHighlight) => {
    returnFocusRef.current = null;
    setLibraryFocusId(null);
    setOpen(false);
    cancelAnimationFrame(jumpRafRef.current);
    jumpRafRef.current = requestAnimationFrame(() => {
      const root = findContentRoot(articleRef.current);
      const headerOffset = headerRef?.current?.offsetHeight || 56;
      const outcome = root ? jumpToHighlight(root, highlight, headerOffset) : "missing";
      setError(outcome === "missing" ? "Passage not found." : "");
      setStatus(outcome === "missing" ? "" : outcome === "block" ? "Jumped to section." : "Jumped to highlight.");
    });
  };

  const handleToolbarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setPill(null);
      scheduleFocusTrigger();
      return;
    }
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    if (buttons.length === 0) return;
    const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let nextIdx = 0;
    if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = buttons.length - 1;
    else if (e.key === "ArrowRight") nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % buttons.length;
    else nextIdx = currentIdx < 0 ? buttons.length - 1 : (currentIdx - 1 + buttons.length) % buttons.length;
    e.preventDefault();
    buttons[nextIdx]?.focus({ preventScroll: true });
  };

  const startInteract = () => {
    window.clearTimeout(interactTimerRef.current);
    interactingRef.current = true;
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="rh-trigger"
        aria-label={current.length ? `Highlights (${current.length})` : "Highlights"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setPill(null);
          setError("");
          setLibraryFocusId(null);
          returnFocusRef.current = null;
          setOpen(true);
        }}
      >
        <Bookmark size={18} aria-hidden="true" />
        {current.length > 0 && <span className="rh-trigger-count">{current.length}</span>}
      </button>
      {active && !open && !quoteDraft && pill && typeof document !== "undefined" && createPortal(
        <div
          ref={barRef}
          className="rh-selection-bar"
          role="toolbar"
          aria-label="Selection actions"
          style={{ left: pill.left, top: pill.top }}
          onKeyDown={handleToolbarKeyDown}
        >
          <button
            type="button"
            className="rh-selection-btn"
            onMouseDown={e => e.preventDefault()}
            onPointerDown={startInteract}
            onTouchStart={startInteract}
            onClick={saveSelection}
          >
            <Bookmark size={14} aria-hidden="true" />
            Highlight
          </button>
          <button
            type="button"
            className="rh-selection-btn"
            onMouseDown={e => e.preventDefault()}
            onPointerDown={startInteract}
            onTouchStart={startInteract}
            onClick={quoteSelection}
          >
            <Quote size={14} aria-hidden="true" />
            Quote
          </button>
        </div>,
        document.body,
      )}
      {error && typeof document !== "undefined" && createPortal(
        <button type="button" className="rh-toast-error" role="alert" onClick={() => setError("")}>{error}</button>,
        document.body,
      )}
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      {active && open && !quoteDraft && typeof document !== "undefined" && (
        <HighlightsDialog
          owner={owner}
          storyId={storyId}
          initialFocusId={libraryFocusId}
          onJump={handleJump}
          onQuote={handleQuoteSaved}
          onClose={closeLibrary}
        />
      )}
      {active && quoteDraft && typeof document !== "undefined" && createPortal(
        <QuoteCard
          text={quoteDraft.text}
          author={quoteDraft.author}
          sourceTitle={quoteDraft.sourceTitle}
          url={quoteDraft.url}
          onClose={closeQuoteCard}
        />,
        document.body,
      )}
    </>
  );
}
