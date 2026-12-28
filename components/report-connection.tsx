"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import {
  REPORT_DETAILS_MAX, REPORT_EXCERPT_MAX, REPORT_REASONS,
  type ConnectionReport, type ReportReason,
} from "@/lib/connection-reports";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { Dialog } from "@/components/common";
import "./connection-dialog.css";

export type ReportTarget = { kind: "intro"; text: string } | { kind: "message"; id: number; text: string };
const LABELS: Record<ReportReason, string> = { spam: "Spam", harassment: "Harassment", scam: "Scam", other: "Other" };

export function ReportConnection({
  owner, peer, connectionId, target = null, onClose, onReported, onBlock,
}: {
  owner: string; peer: string; connectionId: string; target?: ReportTarget | null;
  onClose: () => void; onReported?: (report: ConnectionReport) => void; onBlock?: () => void;
}) {
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");
  const [includeMessage, setIncludeMessage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<ConnectionReport | null>(null);
  const reqRef = useRef<{ key: string; id: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const reveal = useCallback(() => {
    window.setTimeout(() => rootRef.current?.querySelector<HTMLElement>("textarea:focus")?.scrollIntoView({ block: "nearest" }), 60);
  }, []);
  useVisualViewport(true, reveal);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || sent) return;
    const selected = includeMessage ? target : null;
    const payload = {
      owner, id: connectionId, reason, details: details.trim(), includeMessage: selected !== null,
      ...(selected?.kind === "intro" ? { includeIntro: true } : {}),
      ...(selected?.kind === "message" ? { messageId: selected.id } : {}),
    };
    const key = JSON.stringify(payload);
    if (reqRef.current?.key !== key) reqRef.current = { key, id: crypto.randomUUID() };
    setBusy(true); setError("");
    try {
      const result = await api<{ report: ConnectionReport }>("/api/connections/report", { ...payload, requestId: reqRef.current.id }, true);
      setSent(result.report); onReported?.(result.report);
    } catch (err) {
      setError((err as Error).message || "Could not submit report.");
    } finally {
      setBusy(false);
    }
  }

  const remaining = REPORT_DETAILS_MAX - details.length;

  return (
    <Dialog close={() => { if (!busy) onClose(); }} label={`Report @${peer}`} className="connection-dialog">
      <div ref={rootRef} className="connection-shell">
        <header className="connection-head"><h2 dir="auto">Report @{peer}</h2></header>
        {error && <p className="connection-error" role="alert">{error}</p>}
        <div className="connection-body">
          {sent ? (
            <div className="connection-stage">
              <strong style={{ fontSize: 15, textAlign: "center" }} role="status">Report saved</strong>
              <button type="button" className="connection-primary" onClick={onClose}>Done</button>
              {onBlock && <button type="button" className="connection-secondary is-danger" onClick={onBlock}>Block @{peer}</button>}
            </div>
          ) : (
            <form className="connection-intro" onSubmit={submit}>
              <div className="connection-split" role="group" aria-label="Reason">
                {REPORT_REASONS.map((option) => (
                  <button
                    key={option} type="button" aria-pressed={reason === option} disabled={busy}
                    className={reason === option ? "connection-primary" : "connection-secondary"}
                    onClick={() => setReason(option)}
                  >{LABELS[option]}</button>
                ))}
              </div>
              {target && (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, fontSize: 15, cursor: busy ? "default" : "pointer" }}>
                    <input
                      type="checkbox" checked={includeMessage} disabled={busy}
                      onChange={(e) => setIncludeMessage(e.target.checked)}
                      style={{ width: 20, height: 20, minWidth: 20, accentColor: "var(--orange)" }}
                    />
                    <span>Include selected message</span>
                  </label>
                  {includeMessage && (
                    <p className="connection-bubble" dir="auto" style={{ maxHeight: 96, overflowY: "auto" }}>
                      {target.text.slice(0, REPORT_EXCERPT_MAX)}
                    </p>
                  )}
                </>
              )}
              <textarea
                className="connection-field" style={{ minHeight: 88 }} rows={3}
                value={details} maxLength={REPORT_DETAILS_MAX} readOnly={busy}
                placeholder="Details (optional)" aria-label="Details" onFocus={reveal}
                onChange={(e) => { setDetails(e.target.value); if (error) setError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }}
              />
              <div className="connection-foot">
                <span className="connection-count" aria-live="polite">{remaining <= 100 ? `${remaining} left` : ""}</span>
                <button type="submit" className="connection-primary" disabled={busy}>{busy ? "Sending…" : "Report"}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Dialog>
  );
}
