"use client";
import React, { useCallback, useRef, useState } from "react";
import { ArrowUpRight, Bug, Lightbulb, LoaderCircle, MessageSquare } from "lucide-react";
import { Dialog } from "@/components/common";
import { useApp } from "@/components/app-context";
import { api } from "@/lib/client";
import { APP_VERSION, APP_VERSION_LABEL } from "@/lib/site";
import {
  FEEDBACK_CONTACT_MAX,
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_MESSAGE_MIN,
  githubPrefillUrl,
  type FeedbackDiagnostics,
  type FeedbackKind,
} from "@/lib/feedback";
import { useVisualViewport } from "@/hooks/use-visual-viewport";

type FeedbackResponse = {
  ok: true;
  id: string | null;
  issueUrl: string | null;
  issueNumber: number | null;
  saved: boolean;
};

const KIND_OPTIONS: Record<FeedbackKind, { label: string; icon: typeof Bug; placeholder: string }> = {
  bug: {
    label: "Bug",
    icon: Bug,
    placeholder: "What went wrong, and what did you tap or expect to happen?",
  },
  idea: {
    label: "Idea",
    icon: Lightbulb,
    placeholder: "What would make hacx faster, clearer, or better to use?",
  },
  other: {
    label: "Other",
    icon: MessageSquare,
    placeholder: "Share any feedback about hacx…",
  },
};

function captureContext(): { screen: string; diagnostics: FeedbackDiagnostics } {
  if (typeof window === "undefined") return { screen: "/", diagnostics: {} };
  const screen = `${window.location.pathname}${window.location.search}` || "/";
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((navigator as { standalone?: boolean }).standalone);
  const theme =
    document.documentElement.dataset.theme ||
    (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const viewport = `${window.innerWidth}x${window.innerHeight}`;
  return {
    screen,
    diagnostics: {
      standalone,
      theme,
      viewport,
      userAgent: navigator.userAgent,
      version: APP_VERSION,
    },
  };
}

export function FeedbackDialog({ close }: { close: () => void }) {
  const { user, notice } = useApp();
  const [context] = useState(captureContext);
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const revealFocusedField = useCallback(() => {
    const field = formRef.current?.querySelector<HTMLElement>("input:focus, textarea:focus, button:focus");
    if (!field) return;
    requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
    window.setTimeout(() => field.scrollIntoView({ block: "nearest" }), 250);
  }, []);
  useVisualViewport(true, revealFocusedField);

  const prefillHref = githubPrefillUrl({
    kind,
    message,
    contact,
    screen: includeDiagnostics ? context.screen : undefined,
    diagnostics: includeDiagnostics ? context.diagnostics : undefined,
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<FeedbackResponse>("/api/feedback", {
        kind,
        message,
        contact,
        website,
        screen: includeDiagnostics ? context.screen : "",
        diagnostics: includeDiagnostics ? context.diagnostics : {},
      });
      notice(
        result.issueNumber
          ? `Feedback sent — opened issue #${result.issueNumber}`
          : "Feedback sent — thank you",
      );
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog close={close} label="Send feedback" className="feedback-dialog">
      <div className="login-content feedback-content">
        <div className="feedback-head">
          <h2>Send feedback</h2>
          <span className="version-pill">{APP_VERSION_LABEL}</span>
        </div>
        <p className="feedback-lead">
          Reports are saved for review and may open a public GitHub issue — please don’t include passwords or private details.
        </p>
        <form
          ref={formRef}
          onSubmit={submit}
          onFocus={(event) => {
            if (
              event.target instanceof HTMLInputElement ||
              event.target instanceof HTMLTextAreaElement ||
              event.target instanceof HTMLButtonElement
            ) {
              revealFocusedField();
            }
          }}
        >
          <div className="sr-only" aria-hidden="true">
            <label>
              Website
              <input
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </label>
          </div>
          <div className="feedback-kinds" role="group" aria-label="Feedback category">
            {FEEDBACK_KINDS.map((option) => {
              const { label, icon: Icon } = KIND_OPTIONS[option];
              return (
                <button
                  key={option}
                  type="button"
                  className={kind === option ? "is-active" : ""}
                  aria-pressed={kind === option}
                  disabled={busy}
                  onClick={() => setKind(option)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <label>
            Details
            <textarea
              required
              rows={4}
              minLength={FEEDBACK_MESSAGE_MIN}
              maxLength={FEEDBACK_MESSAGE_MAX}
              value={message}
              disabled={busy}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={KIND_OPTIONS[kind].placeholder}
              autoFocus
            />
            <span className="feedback-meta-row">
              <span>{message.trim().length < FEEDBACK_MESSAGE_MIN ? `At least ${FEEDBACK_MESSAGE_MIN} characters` : "Ready to send"}</span>
              <span>{message.length.toLocaleString()} / {FEEDBACK_MESSAGE_MAX.toLocaleString()}</span>
            </span>
          </label>
          <label>
            Reply handle or email (optional)
            <input
              type="text"
              maxLength={FEEDBACK_CONTACT_MAX}
              value={contact}
              disabled={busy}
              onChange={(e) => setContact(e.target.value)}
              placeholder="@hn-handle or email"
              autoCapitalize="none"
              spellCheck={false}
            />
            {user && <span className="feedback-account-note">Signed in as @{user.id} (attached to report)</span>}
          </label>
          <label className="feedback-check">
            <input
              type="checkbox"
              checked={includeDiagnostics}
              disabled={busy}
              onChange={(e) => setIncludeDiagnostics(e.target.checked)}
            />
            <span>
              Include page details ({context.screen}, {context.diagnostics.theme || "default"}, {context.diagnostics.viewport || "browser"})
            </span>
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="feedback-actions">
            <button
              type="submit"
              className="primary"
              disabled={busy || message.trim().length < FEEDBACK_MESSAGE_MIN}
            >
              {busy ? <LoaderCircle size={17} className="spin" /> : "Send feedback"}
            </button>
            <a className="feedback-github-link" href={prefillHref} target="_blank" rel="noopener noreferrer">
              Open on GitHub
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
