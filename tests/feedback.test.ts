import test from "node:test";
import assert from "node:assert/strict";
import { sqliteD1 } from "./sqlite-d1.ts";
import {
  buildGitHubIssuePayload,
  githubPrefillUrl,
  parseFeedbackBody,
} from "../lib/feedback.ts";
import { FeedbackHttpError, submitFeedback } from "../lib/feedback-server.ts";

test("parseFeedbackBody validates and sanitizes valid reports", () => {
  const parsed = parseFeedbackBody({
    kind: "bug",
    message: "  Reply button overlaps bottom bar on mobile \r\n ",
    contact: " @yogesh ",
    screen: "https://hacx.tech/?post=42#top",
    diagnostics: { standalone: true, theme: "dark\n", viewport: "393x852", userAgent: "TestUA/1.0", version: "0.1.0\n" },
  });
  assert.deepEqual(parsed, {
    honeypot: false,
    kind: "bug",
    message: "Reply button overlaps bottom bar on mobile",
    contact: "@yogesh",
    screen: "/?post=42",
    diagnostics: { standalone: true, theme: "dark", viewport: "393x852", userAgent: "TestUA/1.0", version: "0.1.0" },
  });
});

test("parseFeedbackBody rejects invalid payloads and flags honeypot bots", () => {
  assert.deepEqual(parseFeedbackBody({ website: "https://spam.example", kind: "bug", message: "Spam" }), {
    honeypot: true,
  });
  assert.throws(() => parseFeedbackBody(null), /Invalid feedback request/);
  assert.throws(() => parseFeedbackBody({ kind: "other", message: "too short" }), /at least 10/);
  assert.throws(() => parseFeedbackBody({ kind: "unknown", message: "Valid length message here" }), /category/);
  assert.throws(
    () => parseFeedbackBody({ kind: "idea", message: "x".repeat(2001) }),
    /under 2,000/,
  );
  assert.throws(
    () => parseFeedbackBody({ kind: "idea", message: "Valid length message here", contact: "a".repeat(161) }),
    /160 characters/,
  );
});

test("buildGitHubIssuePayload escapes mentions and formats diagnostics safely", () => {
  const payload = buildGitHubIssuePayload(
    {
      kind: "idea",
      message: "Add compact thread density for @alice please!\n```\nblock",
      contact: "@bob",
      screen: "/?view=settings",
      diagnostics: { theme: "dark", userAgent: "UA ```inject" },
    },
    { username: "yogesh", now: Date.UTC(2026, 11, 11, 18, 0, 0) },
  );
  assert.equal(payload.title, "[Idea] Add compact thread density for @alice please!");
  assert.deepEqual(payload.labels, ["enhancement"]);
  assert.match(payload.body, /`yogesh`/);
  assert.match(payload.body, /`@alice`/);
  assert.match(payload.body, /`@bob`/);
  assert.match(payload.body, /"userAgent": "UA '''inject"/);

  const prefill = new URL(
    githubPrefillUrl({
      kind: "bug",
      message: "Thread failed to load",
      screen: "/?post=99",
    }),
  );
  assert.equal(prefill.origin, "https://github.com");
  assert.equal(prefill.pathname, "/yogeshsuryag/hacx/issues/new");
  assert.equal(prefill.searchParams.get("labels"), "bug");
  assert.equal(prefill.searchParams.get("title"), "[Bug] Thread failed to load");
});

test("submitFeedback stores report in D1 and mirrors to GitHub when token is configured", async () => {
  const { sql, db } = sqliteD1();
  let calls = 0;
  let capturedAuth = "";
  let capturedBody: Record<string, unknown> = {};
  const submission = parseFeedbackBody({
    kind: "bug",
    message: "Post sheet closes unexpectedly on swipe down.",
    contact: "alice@example.com",
    screen: "/?post=123",
    diagnostics: { standalone: false, theme: "dark", viewport: "1280x800" },
  });

  const result = await submitFeedback(submission, {
    db,
    username: "alice",
    clientIp: "203.0.113.10",
    githubToken: "test-gh-token",
    fetchFn: async (input, init) => {
      calls++;
      assert.equal(input, "https://api.github.com/repos/yogeshsuryag/hacx/issues");
      capturedAuth = (init?.headers as Record<string, string>).Authorization;
      capturedBody = JSON.parse(String(init?.body));
      return Response.json(
        { number: 42, html_url: "https://github.com/yogeshsuryag/hacx/issues/42" },
        { status: 201 },
      );
    },
  });

  assert.equal(calls, 1);
  assert.equal(capturedAuth, "Bearer test-gh-token");
  assert.equal(capturedBody.title, "[Bug] Post sheet closes unexpectedly on swipe down.");
  assert.equal(result.ok, true);
  assert.equal(result.saved, true);
  assert.equal(result.issueNumber, 42);
  assert.equal(result.issueUrl, "https://github.com/yogeshsuryag/hacx/issues/42");

  const stored = sql.prepare("SELECT * FROM feedback WHERE id = ?").get(result.id!) as Record<string, unknown>;
  assert.equal(stored.kind, "bug");
  assert.equal(stored.username, "alice");
  assert.equal(stored.github_issue_number, 42);
  assert.equal(stored.github_issue_url, "https://github.com/yogeshsuryag/hacx/issues/42");
  assert.equal(stored.github_error, null);
});

test("submitFeedback retries without labels on HTTP 422 and preserves D1 row if GitHub fails", async () => {
  const { sql, db } = sqliteD1();
  const submission = parseFeedbackBody({
    kind: "other",
    message: "Font contrast could be slightly stronger in light theme.",
    screen: "/?view=about",
  });

  const bodies: Record<string, unknown>[] = [];
  const retried = await submitFeedback(submission, {
    db,
    clientIp: "203.0.113.11",
    githubToken: "token",
    fetchFn: async (_input, init) => {
      const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(payload);
      if (bodies.length === 1) return Response.json({ message: "Validation Failed" }, { status: 422 });
      return Response.json(
        { number: 7, html_url: "https://github.com/yogeshsuryag/hacx/issues/7" },
        { status: 201 },
      );
    },
  });
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0].labels, ["feedback"]);
  assert.equal(bodies[1].labels, undefined);
  assert.equal(retried.issueNumber, 7);

  const fallback = await submitFeedback(submission, {
    db,
    clientIp: "203.0.113.12",
    githubToken: "token",
    fetchFn: async () => new Response("Internal Error", { status: 500 }),
  });
  assert.equal(fallback.saved, true);
  assert.equal(fallback.issueNumber, null);
  assert.equal(fallback.issueUrl, null);
  const row = sql.prepare("SELECT github_error FROM feedback WHERE id = ?").get(fallback.id!) as {
    github_error: string;
  };
  assert.equal(row.github_error, "GitHub HTTP 500");
});

test("submitFeedback drops honeypot noise, throttles floods, and fails honestly without storage", async () => {
  const { sql, db } = sqliteD1();
  let fetchCalled = false;
  const spamResult = await submitFeedback(
    { honeypot: true },
    {
      db,
      clientIp: "203.0.113.20",
      githubToken: "token",
      fetchFn: async () => {
        fetchCalled = true;
        return Response.json({}, { status: 201 });
      },
    },
  );
  assert.equal(fetchCalled, false);
  assert.equal(spamResult.saved, false);
  assert.equal(sql.prepare("SELECT COUNT(*) as c FROM feedback").get()?.c, 0);

  const valid = parseFeedbackBody({ kind: "bug", message: "Repeated flood submission message." });
  for (let i = 0; i < 5; i++) {
    await submitFeedback(valid, { db, clientIp: "203.0.113.21", now: 1000 });
  }
  await assert.rejects(
    () => submitFeedback(valid, { db, clientIp: "203.0.113.21", now: 2000 }),
    (err: unknown) => err instanceof FeedbackHttpError && err.status === 429,
  );

  await assert.rejects(
    () => submitFeedback(valid, {}),
    (err: unknown) => err instanceof FeedbackHttpError && err.status === 503,
  );
});
