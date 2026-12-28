"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, CircleAlert, Plus, X } from "lucide-react";
import { Dialog } from "@/components/common";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { api } from "@/lib/client";
import { FIND_LINK_MAX_LENGTH, FIND_ROLES, FIND_STAGES, FIND_TOPICS, validateFindProfile, type FindProfile } from "@/lib/find";
import "./find-editor.css";

type Draft = Omit<FindProfile, "username" | "updated"> & {
  githubUrl: string;
  portfolioUrl: string;
  productUrl: string;
};
type LinkKey = "githubUrl" | "portfolioUrl" | "productUrl" | "url";
const LINK_FIELDS: { key: LinkKey; label: string; chip: string; placeholder: string }[] = [
  { key: "githubUrl", label: "GitHub", chip: "GitHub", placeholder: "https://github.com/..." },
  { key: "portfolioUrl", label: "Portfolio", chip: "Portfolio", placeholder: "https://" },
  { key: "productUrl", label: "Shipped product", chip: "Product", placeholder: "https://" },
  { key: "url", label: "Website", chip: "Website", placeholder: "https://" },
];
const toDraft = (p: FindProfile | null): Draft => ({
  role: p?.role ?? "Builder",
  company: p?.company ?? "",
  headline: p?.headline ?? "",
  lookingFor: p?.lookingFor ?? "",
  topics: p?.topics ?? [],
  stages: p?.stages ?? [],
  location: p?.location ?? "",
  url: p?.url ?? "",
  githubUrl: p?.githubUrl ?? "",
  portfolioUrl: p?.portfolioUrl ?? "",
  productUrl: p?.productUrl ?? "",
});
const prompts = {
  Builder: ["What are you working on?", "Collaborators, feedback, a team…"],
  Founder: ["What are you building?", "Investors, design partners, a co-founder…"],
  Investor: ["What do you invest in?", "Founders, co-investors, introductions…"],
};

export function FindEditor({ owner, initial, onSaved, onClose }: {
  owner: string; initial: FindProfile | null;
  onSaved: (profile: FindProfile | null) => void; onClose: () => void;
}) {
  const [base] = useState<Draft>(() => toDraft(initial));
  const [draft, setDraft] = useState<Draft>(base);
  const [revealed, setRevealed] = useState<LinkKey[]>(() =>
    LINK_FIELDS.map((f) => f.key).filter((key) => Boolean(base[key])),
  );
  const [confirm, setConfirm] = useState<"remove" | "discard" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const linkInputs = useRef<Partial<Record<LinkKey, HTMLInputElement | null>>>({});
  const focusLink = useRef<LinkKey | null>(null);
  const closing = useRef(false);
  useVisualViewport(true);

  useLayoutEffect(() => {
    const key = focusLink.current;
    if (!key) return;
    focusLink.current = null;
    linkInputs.current[key]?.focus({ preventScroll: true });
  }, [revealed]);

  function patch(next: Partial<Draft>) {
    setDraft(prev => ({ ...prev, ...next }));
    setConfirm(null);
    setError("");
  }
  function revealLink(key: LinkKey) {
    focusLink.current = key;
    setRevealed((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }
  async function finish(done: () => void) {
    if (closing.current) return;
    closing.current = true;
    const dialog = form.current?.closest("dialog");
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (dialog && !reduce) {
      dialog.classList.add("find-exit");
      await Promise.allSettled(dialog.getAnimations().map(a => a.finished));
    }
    dialog?.close();
    done();
  }

  function close() {
    if (busy) return;
    if (confirm) return setConfirm(null);
    if (JSON.stringify(draft) !== JSON.stringify(base)) return setConfirm("discard");
    void finish(onClose);
  }

  async function save(action: "publish" | "remove") {
    if (busy || closing.current) return;
    setError("");
    try {
      const profile = action === "publish" ? validateFindProfile(draft, owner) : undefined;
      setBusy(true);
      const result = await api<{ profile: FindProfile | null }>("/api/find", { action, owner, profile }, true);
      await finish(() => onSaved(result.profile));
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Couldn’t update your profile. Try again.");
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!confirm) void save("publish");
  }

  const choices = (key: "topics" | "stages", label: string, options: readonly string[]) => {
    const selected = draft[key];
    return <fieldset>
      <legend>{label} <span>{selected.length}/4</span></legend>
      <div className="find-options">
        {options.map(option => {
          const picked = selected.includes(option);
          return <button key={option} type="button" aria-pressed={picked}
            disabled={!picked && selected.length >= 4}
            onClick={() => patch({ [key]: picked ? selected.filter(x => x !== option) : [...selected, option] })}>
            {option}
          </button>;
        })}
      </div>
    </fieldset>;
  };

  const activeLinks = LINK_FIELDS.filter((f) => revealed.includes(f.key));
  const addableLinks = LINK_FIELDS.filter((f) => !revealed.includes(f.key));

  return <Dialog close={close} className="find-editor" label={initial ? "Edit Find profile" : "Join Find"}>
    <form ref={form} onSubmit={submit} noValidate aria-busy={busy}>
      <header><h2>{initial ? "Edit Find profile" : "Join Find"}</h2></header>
      <fieldset className="find-fields" disabled={busy || !!confirm}>
        <div className="find-role" role="group" aria-label="Role">
          {FIND_ROLES.map(role => <button key={role} type="button" aria-pressed={role === draft.role} onClick={() => patch({ role })}>{role}</button>)}
        </div>
        <label>{prompts[draft.role][0]}
          <textarea rows={2} maxLength={160} required value={draft.headline}
            onChange={e => patch({ headline: e.target.value })} />
        </label>
        <label>Looking for
          <input maxLength={120} required value={draft.lookingFor} placeholder={prompts[draft.role][1]}
            onChange={e => patch({ lookingFor: e.target.value })} />
        </label>
        {choices("topics", "Topics", FIND_TOPICS)}
        {choices("stages", "Stages", FIND_STAGES)}
        <fieldset className="find-links-editor">
          <legend>Links</legend>
          <div className="find-links-fields">
            {activeLinks.map(({ key, label, placeholder }) => (
              <label key={key}>
                {label}
                <span className="find-link-input">
                  <input
                    ref={(el) => { linkInputs.current[key] = el; }}
                    type="url"
                    maxLength={FIND_LINK_MAX_LENGTH}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="url"
                    placeholder={placeholder}
                    value={draft[key]}
                    onChange={e => patch({ [key]: e.target.value })}
                  />
                  {draft[key] && (
                    <button
                      type="button"
                      className="find-link-clear"
                      aria-label={`Clear ${label}`}
                      onClick={() => {
                        patch({ [key]: "" });
                        linkInputs.current[key]?.focus({ preventScroll: true });
                      }}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </label>
            ))}
            {addableLinks.length > 0 && (
              <div className="find-options find-link-adds">
                {addableLinks.map(({ key, label, chip }) => (
                  <button
                    key={key}
                    type="button"
                    className="find-link-add"
                    aria-label={`Add ${label} link`}
                    onClick={() => revealLink(key)}
                  >
                    <Plus size={14} aria-hidden="true" />
                    {chip}
                  </button>
                ))}
              </div>
            )}
          </div>
        </fieldset>
        <details open={!!(initial?.company || initial?.location)}>
          <summary>Company and location <ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="find-company-grid">
            <label>Company<input maxLength={64} autoComplete="organization" value={draft.company} onChange={e => patch({ company: e.target.value })} /></label>
            <label>Location<input maxLength={64} value={draft.location} onChange={e => patch({ location: e.target.value })} /></label>
          </div>
        </details>
      </fieldset>
      <footer>
        {error && <p role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>}
        {confirm ? <div className="find-confirm" role="group" aria-label="Confirm changes">
          <strong>{confirm === "remove" ? "Remove your public profile? Your inbox stays." : "Discard your changes?"}</strong>
          <button type="button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
          <button type="button" className="find-danger" disabled={busy}
            onClick={() => confirm === "remove" ? void save("remove") : void finish(onClose)}>
            {confirm === "remove" ? "Remove" : "Discard"}
          </button>
        </div> : <>
          {initial && <button type="button" className="find-danger" disabled={busy} onClick={() => setConfirm("remove")}>Remove</button>}
          <small>Public as @{owner}</small>
          <button type="submit" disabled={busy} className="find-cta">{busy ? "Saving…" : initial ? "Save" : "Publish"}</button>
        </>}
      </footer>
    </form>
  </Dialog>;
}
