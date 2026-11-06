# Hacx

A responsive Hacker News client and installable PWA with an X-inspired social feed. React 19, TypeScript, Vinext/Vite, Cloudflare Workers, and D1.

## Run locally

```sh
npm ci
# Put a random 32-byte hex HN_SESSION_KEY in the ignored .dev.vars file.
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_equal_lockjaw.sql
npm run dev -- --host 127.0.0.1 --port 5173
```

Restart the preview after rebuilding; a running Worker can retain an older generated module manifest.

Apply the migration only once to each database. Subsequent schema changes require a new Drizzle migration. Hosted Sites deployments apply their own migrations. Production needs the same key configured as a server-side Sites secret; rotating it invalidates existing HN sessions.

## Check

```sh
npm test
npm run typecheck
npm run test:http # running local preview required; HACX_BASE_URL can override the origin
npm run build
```

## Source map

- `components/hacx.tsx`: application shell, client navigation, account and sync lifecycle.
- `components/screen-cache.tsx`, `lib/screen-cache.ts`: retained navigation state, bounded recent details, and anchored scroll restoration.
- `components/feed.tsx`, `discovery.tsx`, `discussion.tsx`: feeds, search, profiles, library, replies.
- `components/stories.tsx`, `common.tsx`: posts, nested comments, safe rich text, dialogs and shared controls.
- `components/settings.tsx`, `dialogs.tsx`: preferences, account sign-in, posting.
- `lib/client.ts`: public-data cache, durable sync queue, and local-storage helpers.
- `lib/navigation.ts`: feed validation, canonical view URLs, and the non-secret Home preference cookie.
- `lib/hn.ts`, `hn-forms.ts`: public HN data and parsing for user-directed account actions.
- `lib/account.ts`, `session-crypto.ts`: same-origin checks, bounded request parsing, opaque sessions and AES-GCM encryption.
- `app/api/hn`: public reads from HN Firebase and Algolia search.
- `app/api/notifications`, `lib/reply-search.ts`, `lib/notification-batch.ts`: owner-bound reply discovery across HN contribution history, verified against HN, with resumable scans and stable pagination.
- `app/api/account`: HN sign-in, logout, vote state, votes, replies and submissions.
- `app/api/account/manage`, `lib/hn-manage.ts`, `lib/hn-management.ts`: author permissions, raw edit forms, conflict checks, and single-send edits/deletions with upstream verification.
- `app/api/social`: Hacx library, preferences, follows, quotes and reposts.
- `db/schema.ts`, `drizzle/`: durable data and schema migrations.
- `public/sw.js`: public content and shell caching; never caches account or personal-state endpoints.

## Account model

HN's official API is read-only. Hacx forwards human-initiated login and account actions through HN's web forms. It never stores passwords. The HN session cookie is encrypted at rest; a random, hashed, HttpOnly cookie identifies the browser session. HN's permission, moderation and posting rules remain authoritative. Rejected writes preserve drafts. Author edits/deletions require upstream state confirmation; submission/reply confirmations still depend on HN redirects and need stronger verification. Author controls appear only when HN currently exposes them. Edits load HN’s original form text, keep a device-local draft per account/item, and detect changes elsewhere before overwriting. Deletion requires an explicit confirmation and a verified upstream deleted state. Confirmed changes update retained screens without resetting their reading context; later public reads replace those updates. Deleted comment placeholders preserve surviving descendants. Saved bookmark/history copies receive confirmed changes too, with reading position preserved.

Guest library entries are device-local. Signed-in entries sync through D1 with a durable offline queue. Queue entries are bound to the expected username so an account switch cannot apply another user's pending changes. Acknowledged server state replaces the account cache after queued changes flush, so another device’s deletions stay deleted. Guest imports are consumed only after confirmation and resume after failures. Private sync reads carry the expected username. Hacx quotes/reposts are separate from HN submissions.

Navigation retains visited main tabs, each visited Home feed’s loaded pages and reading position, and the four most recent discussion/profile screens. Hidden Home feeds pause their effects and polling. Feed choice survives reloads and new launches through explicit URLs and a non-secret preference cookie; public startup feeds render on the server. Account switches and full reloads reset the in-memory screen cache. Older details reopen through the public-data cache and reading history.

## Verification limits

Public read endpoints, security boundaries, form parsing, encryption, responsive layout, bookmark flows and archive search can be tested without credentials. A real HN sign-in and user-authorized votes/replies/submissions still require manual account verification. No test should post to HN merely to obtain a green check. Native installation and behavior must also be checked on physical iPhone/Android devices; desktop viewport checks do not prove those behaviors.

Reply discovery scans all submitted contribution IDs in resumable batches and offers older replies. Candidates come from Algolia’s index and are checked against HN for ownership and moderation; indexing delays can delay discovery, and inaccessible index pages produce an error rather than a complete-history claim. Progress is preserved visually during scans; interrupted scans restart the current page. Reply alerts poll while Hacx is open with a five-minute overlap and deduplication. A fresh visit establishes a recent baseline rather than delivering a backlog of OS alerts; the in-app list covers older indexed activity. Background Web Push delivery and reader mode are not configured. Source previews fetch metadata from a restricted set of public hosts; other sources use a link card. Author edit/delete form parsing and write confirmation have structural fixture tests, but authenticated HN forms and real edit/delete actions have not been exercised with a real account. Other HN account-management and moderation actions remain unimplemented. See `PRODUCT.md` for scope and verification requirements.

## Hosting

`.openai/hosting.json` binds this checkout to its private Sites project. Preserve the project ID. Use the Sites skill's source workflow to push the exact checked source, package it, save a version and deploy. Do not put secrets in the hosting manifest or Git.
