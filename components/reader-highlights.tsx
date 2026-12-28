"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArrowUpRight, Bookmark, Check, ExternalLink, Pencil, Trash2, X } from "lucide-react";
import { addHighlight, anchorFromSelection, highlightsStorageKey, jumpToHighlight, loadHighlights, removeHighlight, storyHighlights, syncArticleHighlights, updateHighlightNote, type HighlightAnchor, type ReaderHighlight } from "@/lib/reader-highlights";
import "./reader-highlights.css";

const contentRoot = (ref: RefObject<HTMLElement | null>) => ref.current?.querySelector<HTMLElement>(".reader-content") ?? ref.current;

function useAccountHighlights(owner?: string | null) {
  const key = highlightsStorageKey(owner);
  const [state, setState] = useState(() => ({ key, items: loadHighlights(owner) }));
  const items = useMemo(() => (state.key === key ? state.items : loadHighlights(owner)), [state, key, owner]);
  const commit = useCallback((next: ReaderHighlight[]) => setState({ key, items: next }), [key]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === key || e.key === null) setState({ key, items: loadHighlights(owner) }); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key, owner]);
  return { key, items, commit };
}

export function HighlightsLibrary({ owner, storyId, onJump, onClose }: { owner?: string | null; storyId?: number; onJump?: (h: ReaderHighlight) => void; onClose?: () => void }) {
  const { key, items, commit } = useAccountHighlights(owner);
  const visible = useMemo(() => (storyId ? storyHighlights(items, storyId) : items), [items, storyId]);
  const [edit, setEdit] = useState<{ key: string; id: string; draft: string } | null>(null);
  const [confirm, setConfirm] = useState<{ key: string; id: string } | null>(null);
  const [status, setStatus] = useState(""), [error, setError] = useState("");
  const editing = edit?.key === key ? edit : null;
  const confirmId = confirm?.key === key ? confirm.id : null;

  const saveNote = (id: string) => {
    if (!editing) return;
    const res = updateHighlightNote(owner, id, editing.draft);
    if (!res.ok) return setError("Could not save note on this device.");
    commit(res.items); setEdit(null); setError(""); setStatus("Note saved.");
  };
  const confirmRemove = (id: string) => {
    const res = removeHighlight(owner, id);
    if (!res.ok) return setError("Could not remove highlight on this device.");
    commit(res.items); setConfirm(null); setError(""); setStatus("Highlight removed.");
  };

  return (
    <div className="rh-panel" onKeyDown={e => {
      if (e.key !== "Escape") return;
      if (editing) { e.preventDefault(); e.stopPropagation(); setEdit(null); return; }
      if (confirmId) { e.preventDefault(); e.stopPropagation(); setConfirm(null); return; }
      onClose?.();
    }}>
      <header className="rh-head">
        <h2>Highlights{visible.length > 0 && <span className="rh-count">{visible.length}</span>}</h2>
        {onClose && <button type="button" className="rh-icon-btn" aria-label="Close highlights" onClick={onClose}><X size={20} aria-hidden="true" /></button>}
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
                  <textarea value={editing.draft} maxLength={2000} rows={3} autoFocus aria-label="Highlight note" placeholder="Add note" onChange={e => setEdit({ key, id: item.id, draft: e.target.value })} />
                  <div className="rh-editor-actions">
                    <button type="button" className="rh-btn" onClick={() => setEdit(null)}>Cancel</button>
                    <button type="submit" className="rh-btn rh-btn-primary"><Check size={15} aria-hidden="true" />Save</button>
                  </div>
                </form>
              ) : item.note && <p className="rh-note">{item.note}</p>}
              <div className="rh-actions">
                {onJump ? (
                  <button type="button" className="rh-action" onClick={() => onJump(item)}><ArrowUpRight size={15} aria-hidden="true" />Jump</button>
                ) : item.url && (
                  <a className="rh-action" href={item.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />Source</a>
                )}
                <button type="button" className="rh-action" onClick={() => { setConfirm(null); setError(""); setEdit({ key, id: item.id, draft: item.note }); }}><Pencil size={14} aria-hidden="true" />{item.note ? "Edit" : "Note"}</button>
                {confirmId === item.id ? (
                  <span className="rh-confirm">
                    <button type="button" className="rh-action rh-danger" onClick={() => confirmRemove(item.id)}>Remove</button>
                    <button type="button" className="rh-action" onClick={() => setConfirm(null)}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" className="rh-action rh-danger" aria-label="Remove highlight" onClick={() => { setEdit(null); setError(""); setConfirm({ key, id: item.id }); }}><Trash2 size={14} aria-hidden="true" />Remove</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReaderHighlights({ storyId, title, url, articleRef, headerRef, owner, active = true }: {
  storyId: number; title: string; url?: string; articleRef: RefObject<HTMLElement | null>; headerRef?: RefObject<HTMLElement | null>; owner?: string | null; active?: boolean;
}) {
  const { items, commit } = useAccountHighlights(owner);
  const current = useMemo(() => storyHighlights(items, storyId), [items, storyId]);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(""), [error, setError] = useState("");
  const [pill, setPill] = useState<{ anchor: HighlightAnchor; left: number; top: number } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null), triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!active) return;
    syncArticleHighlights(contentRoot(articleRef), current);
    return () => { syncArticleHighlights(null, []); };
  }, [active, articleRef, current]);
  useEffect(() => {
    if (!active || open) return;
    let raf = 0;
    const readSelection = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const root = contentRoot(articleRef), found = root && anchorFromSelection(root, window.getSelection());
        if (!found) { setPill(null); return; }
        const headerBottom = headerRef?.current?.getBoundingClientRect().bottom ?? 56;
        const vw = window.visualViewport?.width ?? window.innerWidth, vh = window.visualViewport?.height ?? window.innerHeight;
        const left = Math.max(64, Math.min(vw - 64, found.rect.left + found.rect.width / 2));
        const below = found.rect.bottom + 10;
        const top = below + 48 < vh ? Math.max(headerBottom + 8, below) : Math.max(headerBottom + 8, found.rect.top - 52);
        setPill({ anchor: found.anchor, left, top });
      });
    };
    document.addEventListener("selectionchange", readSelection);
    window.addEventListener("scroll", readSelection, { passive: true });
    return () => { cancelAnimationFrame(raf); document.removeEventListener("selectionchange", readSelection); window.removeEventListener("scroll", readSelection); };
  }, [active, open, articleRef, headerRef]);
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const close = () => { setOpen(false); triggerRef.current?.focus({ preventScroll: true }); };
  const saveSelection = () => {
    if (!pill) return;
    const res = addHighlight(owner, { storyId, title, url, anchor: pill.anchor });
    if (!res.ok) return setError("Could not save highlight on this device.");
    commit(res.items); setPill(null); setError(""); window.getSelection()?.removeAllRanges(); setStatus("Highlight saved.");
  };
  const handleJump = (highlight: ReaderHighlight) => {
    const root = contentRoot(articleRef);
    close();
    const outcome = root ? jumpToHighlight(root, highlight, headerRef?.current?.offsetHeight ?? 56) : "missing";
    setError(outcome === "missing" ? "Passage not found." : "");
    setStatus(outcome === "missing" ? "" : outcome === "block" ? "Jumped to section." : "Jumped to highlight.");
  };

  return (
    <>
      <button ref={triggerRef} type="button" className="rh-trigger" aria-label={current.length ? `Highlights (${current.length})` : "Highlights"} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setPill(null); setError(""); setOpen(true); }}>
        <Bookmark size={17} aria-hidden="true" />
        {current.length > 0 && <span className="rh-trigger-count">{current.length}</span>}
      </button>
      {active && !open && pill && (
        <div className="rh-selection-bar" role="toolbar" aria-label="Selection" style={{ left: pill.left, top: pill.top }}>
          <button type="button" className="rh-selection-btn" onPointerDown={e => e.preventDefault()} onClick={saveSelection}><Bookmark size={15} aria-hidden="true" />Highlight</button>
        </div>
      )}
      {error && <button type="button" className="rh-toast-error" role="alert" onClick={() => setError("")}>{error}</button>}
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      <dialog ref={dialogRef} className="rh-dialog" aria-label="Highlights" onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === dialogRef.current) close(); }}>
        <HighlightsLibrary owner={owner} storyId={storyId} onJump={handleJump} onClose={close} />
      </dialog>
    </>
  );
}
