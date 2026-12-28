"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import {
  REPORT_DETAILS_MAX, REPORT_EXCERPT_MAX, REPORT_REASONS,
  type ConnectionReport, type ReportReason,
} from "@/lib/connection-reports";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { Dialog } from "@/components/common";
import "./connection-dialog.css";

export type ReportTarget =
  | { kind: "intro"; text: string }
  | { kind: "message"; id: number; text: string; at?: number };

const LABELS: Record<ReportReason, string> = { spam: "Spam", harassment: "Harassment", scam: "Scam", other: "Other" };
const targetKey = (t: ReportTarget) => (t.kind === "intro" ? "intro" : `m:${t.id}`);
const clipExcerpt = (text: string) => Array.from(text).slice(0, REPORT_EXCERPT_MAX).join("");

function formatAt(at: number) {
  const date = new Date(at < 1e12 ? at * 1000 : at);
  const options: Intl.DateTimeFormatOptions = date.toDateString() === new Date().toDateString()
    ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  return { iso: date.toISOString(), text: date.toLocaleString("en", options) };
}

function optionLabel(target: ReportTarget) {
  const preview = Array.from(target.text.replace(/\s+/g, " ").trim()).slice(0, 48).join("");
  const clipped = preview.length < target.text.trim().length ? `${preview}…` : preview;
  if (target.kind === "intro") return `Intro: ${clipped}`;
  return target.at !== undefined ? `${formatAt(target.at).text} · ${clipped}` : clipped;
}

export function ReportPanel({
  owner, peer, connectionId, target = null, candidates = [], onClose, onReported, onBlock, onBusyChange,
}: {
  owner: string; peer: string; connectionId: string;
  target?: ReportTarget | null; candidates?: ReportTarget[];
  onClose: () => void; onReported?: (report: ConnectionReport) => void;
  onBlock?: () => void; onBusyChange?: (busy: boolean) => void;
}) {
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");
  const [includeMessage, setIncludeMessage] = useState(false);
  const [pickedKey, setPickedKey] = useState(() => (target ? targetKey(target) : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<ConnectionReport | null>(null);
  const reqRef = useRef<{ key: string; id: string } | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const onBusyChangeRef = useRef(onBusyChange);
  const firstReasonRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onBusyChangeRef.current = onBusyChange;
  });

  useEffect(() => {
    mountedRef.current = true;
    firstReasonRef.current?.focus({ preventScroll: true });
    return () => {
      mountedRef.current = false;
      onBusyChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (sent) doneRef.current?.focus({ preventScroll: true });
  }, [sent]);

  useEffect(() => {
    if (target !== null || !pickedKey) return;
    if (!candidates.some((c) => targetKey(c) === pickedKey)) setPickedKey("");
  }, [target, candidates, pickedKey]);

  const setBusyState = useCallback((next: boolean) => {
    busyRef.current = next;
    onBusyChangeRef.current?.(next);
    if (mountedRef.current) setBusy(next);
  }, []);

  const resolved = target ?? (pickedKey ? (candidates.find((c) => targetKey(c) === pickedKey) ?? null) : null);
  const canInclude = target !== null || candidates.length > 0 || includeMessage;
  const selectionMissing = !sent && includeMessage && target === null && resolved === null;
  const missingMessage = candidates.length > 0
    ? "Selected message is no longer available. Select another message."
    : "Selected message is no longer available. Uncheck sharing to send without it.";
  const visibleError = error || (selectionMissing && !busy ? missingMessage : "");
  const checkboxLabel = target?.kind === "intro"
    ? "Include introduction"
    : target?.kind === "message"
      ? "Include selected message"
      : "Include a message";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || sent) return;
    if (includeMessage && !resolved) {
      setError(missingMessage);
      return;
    }
    const selected = includeMessage ? resolved : null;
    const payload = {
      owner, id: connectionId, reason, details: details.trim(), includeMessage: selected !== null,
      ...(selected?.kind === "intro" ? { includeIntro: true } : {}),
      ...(selected?.kind === "message" ? { messageId: selected.id } : {}),
    };
    const key = JSON.stringify(payload);
    if (reqRef.current?.key !== key) reqRef.current = { key, id: crypto.randomUUID() };
    setBusyState(true); setError("");
    try {
      const result = await api<{ report: ConnectionReport }>("/api/connections/report", { ...payload, requestId: reqRef.current.id }, true);
      if (!mountedRef.current) return;
      setSent(result.report);
      onReported?.(result.report);
    } catch (err) {
      if (mountedRef.current) setError((err as Error).message || "Could not submit report.");
    } finally {
      setBusyState(false);
    }
  }

  const remaining = REPORT_DETAILS_MAX - details.length;
  const stamp = resolved?.kind === "message" && resolved.at !== undefined ? formatAt(resolved.at) : null;

  return (
    <div ref={rootRef} className="connection-report-body">
      {visibleError && <p className="connection-error" role="alert">{visibleError}</p>}
      {sent ? (
        <div className="connection-stage connection-report-done">
          <strong role="status">Report saved</strong>
          <button ref={doneRef} type="button" className="connection-primary" onClick={onClose}>Done</button>
          {onBlock && (
            <button type="button" className="connection-secondary is-danger" onClick={onBlock}>Block @{peer}</button>
          )}
        </div>
      ) : (
        <form className="connection-intro connection-report-form" onSubmit={submit}>
          <div className="connection-split" role="group" aria-label="Reason">
            {REPORT_REASONS.map((option, index) => (
              <button
                key={option} ref={index === 0 ? firstReasonRef : undefined}
                type="button" aria-pressed={reason === option} disabled={busy}
                className={reason === option ? "connection-primary" : "connection-secondary"}
                onClick={() => setReason(option)}
              >{LABELS[option]}</button>
            ))}
          </div>
          {canInclude && (
            <div className="connection-report-consent">
              <label className={`connection-report-check${busy ? " is-disabled" : ""}`}>
                <input
                  type="checkbox" checked={includeMessage} disabled={busy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeMessage(checked);
                    if (error) setError("");
                    if (checked && target === null) {
                      setPickedKey((current) =>
                        current && candidates.some((c) => targetKey(c) === current)
                          ? current
                          : (candidates[0] ? targetKey(candidates[0]) : ""),
                      );
                    }
                  }}
                />
                <span>{checkboxLabel}</span>
              </label>
              {includeMessage && target === null && candidates.length > 0 && (
                <select
                  className="connection-report-select" aria-label="Message to include"
                  aria-invalid={selectionMissing || undefined}
                  value={resolved ? targetKey(resolved) : ""} disabled={busy}
                  onChange={(e) => { setPickedKey(e.target.value); if (error) setError(""); }}
                >
                  {!resolved && <option value="" disabled>Select a message</option>}
                  {candidates.map((c) => (
                    <option key={targetKey(c)} value={targetKey(c)}>{optionLabel(c)}</option>
                  ))}
                </select>
              )}
              {includeMessage && resolved && (
                <div className="connection-report-preview">
                  <p className="connection-bubble" dir="auto">{clipExcerpt(resolved.text)}</p>
                  {resolved.kind === "intro" && <span className="connection-intro-label">Introduction</span>}
                  {stamp && <time dateTime={stamp.iso}>{stamp.text}</time>}
                </div>
              )}
            </div>
          )}
          <textarea
            className="connection-field connection-report-details" rows={3}
            value={details} maxLength={REPORT_DETAILS_MAX} readOnly={busy}
            placeholder="Details (optional)" aria-label="Details"
            onFocus={(e) => { const el = e.currentTarget; window.setTimeout(() => el.scrollIntoView({ block: "nearest" }), 60); }}
            onChange={(e) => { setDetails(e.target.value); if (error) setError(""); }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) e.currentTarget.form?.requestSubmit(); }}
          />
          <div className="connection-foot connection-report-foot">
            <span className="connection-count" aria-live="polite">{remaining <= 100 ? `${remaining} left` : ""}</span>
            <div className="connection-report-actions">
              <button type="button" className="connection-secondary" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className="connection-primary" disabled={busy || selectionMissing}>{busy ? "Sending…" : "Report"}</button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

export function ReportConnection({
  owner, peer, connectionId, target = null, candidates = [], onClose, onReported, onBlock,
}: {
  owner: string; peer: string; connectionId: string;
  target?: ReportTarget | null; candidates?: ReportTarget[];
  onClose: () => void; onReported?: (report: ConnectionReport) => void; onBlock?: () => void;
}) {
  const busyRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const reveal = useCallback(() => {
    window.setTimeout(() => rootRef.current?.querySelector<HTMLElement>("textarea:focus")?.scrollIntoView({ block: "nearest" }), 60);
  }, []);
  useVisualViewport(true, reveal);

  return (
    <Dialog close={() => { if (!busyRef.current) onClose(); }} label={`Report @${peer}`} className="connection-dialog">
      <div ref={rootRef} className="connection-shell">
        <header className="connection-head"><h2 dir="auto">Report @{peer}</h2></header>
        <ReportPanel
          owner={owner} peer={peer} connectionId={connectionId}
          target={target} candidates={candidates}
          onClose={onClose} onReported={onReported} onBlock={onBlock}
          onBusyChange={(next) => { busyRef.current = next; }}
        />
      </div>
    </Dialog>
  );
}
