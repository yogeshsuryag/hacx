/** Pull the HN `user=` session cookie out of a login (or other) response. */
export function hnSessionCookie(headers: Headers): string | undefined {
  const values: string[] = [];
  if (typeof headers.getSetCookie === "function") {
    values.push(...headers.getSetCookie());
  }
  if (!values.length) {
    const getAll = (headers as Headers & { getAll?: (name: string) => string[] }).getAll;
    if (typeof getAll === "function") {
      try {
        values.push(...(getAll.call(headers, "Set-Cookie") || []));
      } catch {
        /* getAll() is Set-Cookie-only in some runtimes and may throw otherwise. */
      }
    }
  }
  if (!values.length) {
    const joined = headers.get("set-cookie");
    if (joined) values.push(joined);
  }
  for (const value of values) {
    for (const part of value.split(/,(?=\s*[\w-]+=)/)) {
      const assigned = part.split(";")[0].trim();
      if (/^user=[^\s,;]+$/.test(assigned)) return assigned;
    }
  }
}

const HN_BROWSER_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export async function hnFetch(
  path: string,
  hnCookie?: string,
  body?: URLSearchParams,
) {
  const url = new URL(path, "https://news.ycombinator.com/");
  if (url.origin !== "https://news.ycombinator.com")
    throw new Error("Invalid HN destination.");
  const referer = new URL(url.pathname + url.search, "https://news.ycombinator.com/");
  return fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      Origin: "https://news.ycombinator.com",
      Referer: referer.href,
      "User-Agent": HN_BROWSER_UA,
      ...(hnCookie ? { cookie: hnCookie } : {}),
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: body?.toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
}

/** POST credentials to HN and return the session cookie plus username. */
export async function loginWithHackerNews(username: string, password: string) {
  const response = await hnFetch(
    "/login",
    undefined,
    new URLSearchParams({ acct: username, pw: password, goto: "news" }),
  );
  const hnCookie = hnSessionCookie(response.headers);
  if (!hnCookie) {
    if (response.status === 403 || response.status === 429)
      throw new Error(
        "Hacker News is temporarily refusing sign-ins from this server. Your password has not been stored.",
      );
    throw new Error(
      "Hacker News did not accept this login. Check your username and password.",
    );
  }
  const name = decodeURIComponent(hnCookie.slice(5)).split("&")[0];
  if (!/^[\w-]{1,32}$/.test(name))
    throw new Error("Unexpected Hacker News session.");
  return { username: name, hnCookie };
}
