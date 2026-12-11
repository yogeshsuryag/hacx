import {
  buildGitHubIssuePayload,
  resolveFeedbackRepo,
  type FeedbackSubmission,
  type ValidFeedbackInput,
} from "./feedback.ts";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const GITHUB_TIMEOUT_MS = 5000;

export class FeedbackHttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type SubmitFeedbackDeps = {
  db?: D1Database;
  username?: string | null;
  clientIp?: string;
  githubToken?: string;
  githubRepo?: string;
  fetchFn?: typeof fetch;
  now?: number;
};

export type SubmitFeedbackResult = {
  ok: true;
  id: string | null;
  issueUrl: string | null;
  issueNumber: number | null;
  saved: boolean;
};

async function hashKey(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function checkAndRecordCooldown(db: D1Database, clientIp: string, now: number) {
  const key = `feedback:${await hashKey(clientIp || "unknown")}`;
  try {
    const recent = await db
      .prepare("SELECT count FROM attempts WHERE key = ? AND expires > ?")
      .bind(key, now)
      .first<{ count: number }>();
    if (recent && recent.count >= MAX_PER_WINDOW) {
      throw new FeedbackHttpError(
        "You’ve sent several feedback reports recently. Please wait a few minutes or open a GitHub Issue.",
        429,
      );
    }
    await db
      .prepare(
        "INSERT INTO attempts (key,count,expires) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires < ? THEN 1 ELSE count+1 END, expires=CASE WHEN expires < ? THEN excluded.expires ELSE expires END",
      )
      .bind(key, now + WINDOW_MS, now, now)
      .run();
  } catch (err) {
    if (err instanceof FeedbackHttpError) throw err;
  }
}

async function postGitHubIssue(
  repo: string,
  token: string,
  payload: { title: string; body: string; labels?: string[] },
  fetchFn: typeof fetch,
): Promise<{ number: number; url: string }> {
  const endpoint = `https://api.github.com/repos/${repo}/issues`;
  const request = (bodyPayload: { title: string; body: string; labels?: string[] }) =>
    fetchFn(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "Hacx-Feedback",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });

  let res = await request(payload);
  // Missing repository labels return 422; retry without labels so bugs are never dropped.
  if (res.status === 422 && payload.labels?.length) {
    await res.body?.cancel().catch(() => {});
    res = await request({ title: payload.title, body: payload.body });
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`GitHub HTTP ${res.status}`);
  }
  const data = (await res.json()) as { number?: unknown; html_url?: unknown };
  if (typeof data.number !== "number" || typeof data.html_url !== "string") {
    throw new Error("Invalid GitHub issue response");
  }
  return { number: data.number, url: data.html_url };
}

export async function submitFeedback(
  submission: FeedbackSubmission,
  deps: SubmitFeedbackDeps = {},
): Promise<SubmitFeedbackResult> {
  if (submission.honeypot) {
    return { ok: true, id: null, issueUrl: null, issueNumber: null, saved: false };
  }

  const now = deps.now ?? Date.now();
  const input: Omit<ValidFeedbackInput, "honeypot"> = {
    kind: submission.kind,
    message: submission.message,
    contact: submission.contact,
    screen: submission.screen,
    diagnostics: submission.diagnostics,
  };

  if (deps.db) {
    await checkAndRecordCooldown(deps.db, deps.clientIp || "unknown", now);
  }

  const id = crypto.randomUUID();
  let saved = false;
  if (deps.db) {
    try {
      await deps.db
        .prepare(
          "INSERT INTO feedback (id, kind, message, contact, username, screen, diagnostics_json, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          id,
          input.kind,
          input.message,
          input.contact,
          deps.username || null,
          input.screen,
          JSON.stringify(input.diagnostics),
          now,
        )
        .run();
      saved = true;
    } catch {
      saved = false;
    }
  }

  let issueNumber: number | null = null;
  let issueUrl: string | null = null;
  let githubError: string | null = null;
  const token = deps.githubToken?.trim();

  if (token) {
    try {
      const repo = resolveFeedbackRepo(deps.githubRepo);
      const payload = buildGitHubIssuePayload(input, { username: deps.username, now });
      const created = await postGitHubIssue(repo, token, payload, deps.fetchFn ?? fetch);
      issueNumber = created.number;
      issueUrl = created.url;
    } catch (err) {
      githubError = (err instanceof Error ? err.message : "GitHub error").slice(0, 200);
    }

    if (saved && deps.db) {
      try {
        await deps.db
          .prepare(
            "UPDATE feedback SET github_issue_number = ?, github_issue_url = ?, github_error = ? WHERE id = ?",
          )
          .bind(issueNumber, issueUrl, githubError, id)
          .run();
      } catch {
        // Non-fatal: feedback row or GitHub issue already exists.
      }
    }
  }

  if (!saved && !issueUrl) {
    throw new FeedbackHttpError(
      githubError
        ? "Couldn’t submit feedback right now. Please try opening a GitHub Issue instead."
        : "Feedback storage is temporarily unavailable. Please try opening a GitHub Issue instead.",
      503,
    );
  }

  return {
    ok: true,
    id: saved ? id : null,
    issueUrl,
    issueNumber,
    saved,
  };
}
