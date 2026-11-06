"use client";
import { useEffect, useState } from "react";
import { Pencil, Trash2, LoaderCircle } from "lucide-react";
import type { Item } from "@/lib/hn";
import type { EditableFields } from "@/lib/hn-manage";
import { restoreEditDraft } from "@/lib/drafts";
import { api, stored, saveLocal } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Dialog } from "@/components/common";

type Permissions = { canEdit: boolean; canDelete: boolean; editable?: EditableFields };
export function AuthorActions({ item, close }: { item: Item; close?: () => void }) {
  const { user, updated, notice } = useApp();
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user || item.by !== user.id || item.deleted) return;
    let current = true;
    setPermissions(null); setError("");
    void api<Permissions>(`/api/account/manage?owner=${encodeURIComponent(user.id)}&id=${item.id}`)
      .then(value => { if (current) setPermissions(value); })
      .catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [user?.id, item.id, item.by, item.deleted, attempt]);
  if (!user || item.by !== user.id || item.deleted) return null;
  async function remove() {
    setBusy(true); setError("");
    try {
      const result = await api<{ item: Item }>("/api/account/manage", {
        action: "delete", id: item.id, owner: user!.id, confirmed: true,
      });
      if (!updated(result.item, user!.id)) throw new Error("Your account changed. Check Hacker News for the result.");
      setMode(null); close?.(); notice("Deleted on Hacker News");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <>
      {!permissions && !error && <span className="author-actions-loading" role="status" aria-label="Checking author permissions"><LoaderCircle size={16} className="spin" /></span>}
      {error && !mode && <><p className="author-action-error" role="alert">{error}</p><button onClick={() => setAttempt(value => value + 1)}>Try again</button></>}
      {permissions?.canEdit && <button onClick={() => { setError(""); setMode("edit"); }}><Pencil size={16} />Edit</button>}
      {permissions?.canDelete && <button className="danger-text" onClick={() => { setError(""); setMode("delete"); }}><Trash2 size={16} />Delete</button>}
      {mode === "edit" && <EditItem key={`${user.id}:${item.id}`} item={item} owner={user.id}
        close={() => setMode(null)} done={() => { setMode(null); close?.(); }} />}
      {mode === "delete" && (
        <Dialog label="Delete from Hacker News" close={() => { if (!busy) setMode(null); }}>
          <div className="author-confirm">
            <h2>Delete {item.type === "comment" ? "reply" : "post"}?</h2>
            <p>This deletes it from Hacker News. You can’t undo this.</p>
            {error && <p className="inline-error" role="alert">{error}</p>}
            <div className="author-confirm-actions">
              <button className="outline" disabled={busy} onClick={() => setMode(null)}>Cancel</button>
              <button className="primary danger-button" disabled={busy} onClick={() => void remove()}>
                {busy ? <LoaderCircle size={17} className="spin" /> : "Delete"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

function EditItem({ item, owner, close, done }: { item: Item; owner: string; close: () => void; done: () => void }) {
  const { updated, notice } = useApp();
  const key = `hacx-edit-${owner}-${item.id}`;
  const [original, setOriginal] = useState<EditableFields | null>(null);
  const [fields, setFields] = useState<EditableFields>({});
  const [conflict, setConflict] = useState<EditableFields | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    void api<Permissions>(`/api/account/manage?owner=${encodeURIComponent(owner)}&id=${item.id}&mode=edit`)
      .then(value => {
        if (!current || !value.editable) return;
        const restored = restoreEditDraft(value.editable, stored(key, null));
        setOriginal(value.editable); setFields(restored.fields); setConflict(restored.conflict);
      })
      .catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [owner, item.id, key, attempt]);
  useEffect(() => { if (original && !conflict) saveLocal(key, { fields, original }); }, [original, key, fields, conflict]);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await api<{ item: Item }>("/api/account/manage", {
        action: "edit", id: item.id, owner, original, fields,
      });
      if (!updated(result.item, owner)) throw new Error("Your account changed. Check Hacker News for the result.");
      saveLocal(key, null); notice("Saved on Hacker News"); done();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Dialog label="Edit on Hacker News" close={() => { if (!busy) close(); }}>
      <form className="composer" onSubmit={submit}>
        <div className="composer-heading"><span>Edit {item.type === "comment" ? "reply" : "post"}</span></div>
        {!original && !error && <div className="author-editor-loading" role="status" aria-label="Loading original post"><LoaderCircle size={22} className="spin" /></div>}
        {original && <div className="compose-inputs">
          {fields.title !== undefined && <input className="compose-title" aria-label="Post title" value={fields.title} maxLength={80} required
            onChange={e => setFields(value => ({ ...value, title: e.target.value }))} />}
          {fields.url !== undefined && <input aria-label="Article URL" type="url" value={fields.url} maxLength={2048}
            onChange={e => setFields(value => ({ ...value, url: e.target.value }))} />}
          {fields.text !== undefined && <textarea aria-label={item.type === "comment" ? "Reply text" : "Post text"}
            value={fields.text} maxLength={10000} required={item.type === "comment"} autoFocus
            onChange={e => setFields(value => ({ ...value, text: e.target.value }))} />}
        </div>}
        {conflict && <div className="edit-conflict" role="alert">
          <p>This post changed on Hacker News. Review the latest version above.</p>
          <button className="outline" type="button" onClick={() => { setFields(conflict); setConflict(null); }}>Restore draft</button>
          <button className="outline" type="button" onClick={() => setConflict(null)}>Use latest</button>
        </div>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="composer-bottom">
          {!original && error ? <button className="outline" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button> : <span />}
          <button className="primary" disabled={busy || !original || Boolean(conflict)}>{busy ? <LoaderCircle size={17} className="spin" /> : "Save"}</button>
        </div>
      </form>
    </Dialog>
  );
}
