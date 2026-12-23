export const FEEDBACK_KINDS = ["bug", "idea", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_REPO_DEFAULT = "yogeshsuryag/hacx";
export const FEEDBACK_MAX_BYTES = 8192;
export const FEEDBACK_MESSAGE_MIN = 10;
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_CONTACT_MAX = 160;
export const FEEDBACK_SCREEN_MAX = 200;

export type FeedbackDiagnostics = {
  standalone?: boolean;
  theme?: string;
  viewport?: string;
  userAgent?: string;
  version?: string;
};

export type ValidFeedbackInput = {
  honeypot: false;
  kind: FeedbackKind;
  message: string;
  contact: string;
  screen: string;
  diagnostics: FeedbackDiagnostics;
};

export type FeedbackSubmission = { honeypot: true } | ValidFeedbackInput;

const KIND_META: Record<FeedbackKind, { prefix: string; label: string; title: string }> = {
  bug: { prefix: "[Bug]", label: "bug", title: "Bug report" },
  idea: { prefix: "[Idea]", label: "enhancement", title: "Feature idea" },
  other: { prefix: "[Feedback]", label: "feedback", title: "General feedback" },
};

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

function stripControl(value: string, preserveNewlines = false): string {
  return value.replace(
    preserveNewlines ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g,
    "",
  );
}

export function resolveFeedbackRepo(raw?: string): string {
  const trimmed = raw?.trim() || "";
  return REPO_RE.test(trimmed) ? trimmed : FEEDBACK_REPO_DEFAULT;
}

export function sanitizeScreen(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = stripControl(raw).trim();
  if (!cleaned) return "";
  try {
    if (/^https?:\/\//i.test(cleaned)) {
      const parsed = new URL(cleaned);
      return `${parsed.pathname}${parsed.search}`.slice(0, FEEDBACK_SCREEN_MAX);
    }
  } catch {
    // Fall back to relative sanitization below.
  }
  const withoutHash = cleaned.split("#")[0] || "";
  const normalized = withoutHash.startsWith("/") ? withoutHash : `/${withoutHash}`;
  return normalized.slice(0, FEEDBACK_SCREEN_MAX);
}

export function sanitizeDiagnostics(raw: unknown): FeedbackDiagnostics {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const rec = raw as Record<string, unknown>;
  const out: FeedbackDiagnostics = {};
  if (typeof rec.standalone === "boolean") out.standalone = rec.standalone;
  if (typeof rec.theme === "string") {
    const theme = stripControl(rec.theme).trim().slice(0, 24);
    if (theme) out.theme = theme;
  }
  if (typeof rec.viewport === "string") {
    const viewport = stripControl(rec.viewport).trim().slice(0, 32);
    if (viewport) out.viewport = viewport;
  }
  if (typeof rec.userAgent === "string") {
    const userAgent = stripControl(rec.userAgent).trim().slice(0, 240);
    if (userAgent) out.userAgent = userAgent;
  }
  if (typeof rec.version === "string") {
    const version = stripControl(rec.version).trim().slice(0, 32);
    if (version) out.version = version;
  }
  return out;
}

export function parseFeedbackBody(body: unknown): FeedbackSubmission {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Invalid feedback request.");
  }
  const rec = body as Record<string, unknown>;
  if (typeof rec.website === "string" && rec.website.trim().length > 0) {
    return { honeypot: true };
  }
  if (typeof rec.kind !== "string" || !FEEDBACK_KINDS.includes(rec.kind as FeedbackKind)) {
    throw new Error("Choose a feedback category.");
  }
  if (typeof rec.message !== "string") {
    throw new Error("Please describe the bug or feedback.");
  }
  const message = stripControl(rec.message.replace(/\r\n?/g, "\n"), true).trim();
  if (message.length < FEEDBACK_MESSAGE_MIN) {
    throw new Error(`Please add at least ${FEEDBACK_MESSAGE_MIN} characters so we can investigate.`);
  }
  if (message.length > FEEDBACK_MESSAGE_MAX) {
    throw new Error(`Please keep feedback under ${FEEDBACK_MESSAGE_MAX.toLocaleString()} characters.`);
  }
  let contact = "";
  if (rec.contact !== undefined) {
    if (typeof rec.contact !== "string") throw new Error("Invalid contact details.");
    contact = stripControl(rec.contact).trim();
    if (contact.length > FEEDBACK_CONTACT_MAX) {
      throw new Error(`Contact info must be ${FEEDBACK_CONTACT_MAX} characters or fewer.`);
    }
  }
  return {
    honeypot: false,
    kind: rec.kind as FeedbackKind,
    message,
    contact,
    screen: sanitizeScreen(rec.screen),
    diagnostics: sanitizeDiagnostics(rec.diagnostics),
  };
}

/** Escape `@username` tokens so bug reports never notify unrelated GitHub accounts. */
export function escapeGitHubMentions(text: string): string {
  return text.replace(/(^|[\s(])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\b/g, "$1`@$2`");
}

function inlineCode(value: string): string {
  return `\`${value.replace(/[`\n\r]/g, " ").trim()}\``;
}

export function buildGitHubIssuePayload(
  input: Omit<ValidFeedbackInput, "honeypot">,
  options: { username?: string | null; now?: number } = {},
): { title: string; body: string; labels: string[] } {
  const meta = KIND_META[input.kind];
  const firstLine =
    input.message
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) || meta.title;
  const collapsed = firstLine.replace(/\s+/g, " ");
  const summary = collapsed.length > 90 ? `${collapsed.slice(0, 89).trimEnd()}…` : collapsed;
  const title = `${meta.prefix} ${summary}`;

  const lines: string[] = [
    `- **Category:** ${meta.title}`,
    `- **Reported:** ${new Date(options.now ?? Date.now()).toISOString()}`,
    `- **HN account:** ${options.username ? inlineCode(options.username) : "Guest"}`,
  ];
  if (input.contact) lines.push(`- **Contact:** ${escapeGitHubMentions(input.contact.replace(/[\r\n]+/g, " "))}`);
  if (input.screen) lines.push(`- **Screen:** ${inlineCode(input.screen)}`);

  const sections: string[] = [
    lines.join("\n"),
    `### Description\n\n${escapeGitHubMentions(input.message)}`,
  ];

  if (Object.keys(input.diagnostics).length > 0) {
    const safeJson = JSON.stringify(input.diagnostics, null, 2).replace(/```/g, "'''");
    sections.push(`### Diagnostics\n\n\`\`\`json\n${safeJson}\n\`\`\``);
  }

  return {
    title,
    body: sections.join("\n\n"),
    labels: [meta.label],
  };
}

export function githubPrefillUrl(
  input: {
    kind: FeedbackKind;
    message?: string;
    contact?: string;
    screen?: string;
    diagnostics?: FeedbackDiagnostics;
  },
  repo = FEEDBACK_REPO_DEFAULT,
): string {
  const cleanMessage = stripControl((input.message || "").replace(/\r\n?/g, "\n"), true).trim().slice(0, 700);
  const meta = KIND_META[input.kind];
  const payload = buildGitHubIssuePayload({
    kind: input.kind,
    message: cleanMessage || `${meta.title} on hacx`,
    contact: stripControl(input.contact || "").trim().slice(0, FEEDBACK_CONTACT_MAX),
    screen: sanitizeScreen(input.screen),
    diagnostics: sanitizeDiagnostics(input.diagnostics),
  });
  const params = new URLSearchParams({
    labels: payload.labels[0],
    title: cleanMessage ? payload.title : `${meta.prefix} `,
    body: cleanMessage ? payload.body : payload.body.replace(`### Description\n\n${meta.title} on hacx`, "### Description\n\n"),
  });
  return `https://github.com/${resolveFeedbackRepo(repo)}/issues/new?${params.toString()}`;
}
