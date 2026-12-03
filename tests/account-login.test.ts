import { test } from "node:test";
import assert from "node:assert/strict";
import { hnSessionCookie, loginWithHackerNews } from "../lib/hn-login.ts";

const SESSION = "user=alice&aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SET_COOKIE = `${SESSION}; Expires=Thu, 31-Dec-2150 23:59:59 GMT; HttpOnly; SameSite=Lax; Secure`;
const OTHER = "pref=yes; Expires=Thu, 31-Dec-2150 23:59:59 GMT; Path=/";

/** Mimics runtimes where Headers.get("set-cookie") is hidden and only getSetCookie() works. */
class HiddenSetCookieHeaders extends Headers {
  #cookies: string[];
  constructor(cookies: string[]) {
    super();
    this.#cookies = cookies;
  }
  get(name: string) {
    if (name.toLowerCase() === "set-cookie") return null;
    return super.get(name);
  }
  getSetCookie() {
    return this.#cookies.slice();
  }
}

test("hnSessionCookie reads user= from getSetCookie when get('set-cookie') is null", () => {
  const headers = new HiddenSetCookieHeaders([OTHER, SET_COOKIE]);
  assert.equal(headers.get("set-cookie"), null);
  assert.equal(hnSessionCookie(headers), SESSION);
});

test("hnSessionCookie still parses a joined Set-Cookie string whose Expires dates contain commas", () => {
  const headers = new Headers();
  headers.append("Set-Cookie", OTHER);
  headers.append("Set-Cookie", SET_COOKIE);
  const joined = headers.get("set-cookie");
  assert.ok(joined && joined.includes("Thu,"));
  const onlyGet = {
    get(name: string) {
      return name.toLowerCase() === "set-cookie" ? joined : null;
    },
  } as Headers;
  assert.equal(hnSessionCookie(onlyGet), SESSION);
});

test("loginWithHackerNews accepts a mocked HN 302 whose Set-Cookie is only visible via getSetCookie", async () => {
  const original = globalThis.fetch;
  let seen: { url: string; init?: RequestInit } | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen = { url: String(input), init };
    return {
      status: 302,
      headers: new HiddenSetCookieHeaders([SET_COOKIE]),
    } as unknown as Response;
  }) as typeof fetch;
  try {
    const result = await loginWithHackerNews("alice", "secret-password");
    assert.deepEqual(result, { username: "alice", hnCookie: SESSION });
    assert.equal(seen?.url, "https://news.ycombinator.com/login");
    assert.equal(seen?.init?.method, "POST");
    assert.equal(seen?.init?.redirect, "manual");
    assert.equal(seen?.init?.body, "acct=alice&pw=secret-password&goto=news");
    const headers = new Headers(seen?.init?.headers);
    assert.equal(headers.get("content-type"), "application/x-www-form-urlencoded");
    assert.equal(headers.get("origin"), "https://news.ycombinator.com");
    assert.equal(headers.get("referer"), "https://news.ycombinator.com/login");
    assert.match(headers.get("user-agent") || "", /Mozilla\/5\.0/);
  } finally {
    globalThis.fetch = original;
  }
});

test("loginWithHackerNews reports a refused sign-in vs a rejected password", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      ({ status: 403, headers: new HiddenSetCookieHeaders([]) }) as unknown as Response) as typeof fetch;
    await assert.rejects(
      loginWithHackerNews("alice", "secret-password"),
      /temporarily refusing sign-ins/,
    );
    globalThis.fetch = (async () =>
      ({ status: 200, headers: new Headers() }) as unknown as Response) as typeof fetch;
    await assert.rejects(
      loginWithHackerNews("alice", "secret-password"),
      /did not accept this login/,
    );
  } finally {
    globalThis.fetch = original;
  }
});
