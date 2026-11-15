# Hacx

A responsive Hacker News client and installable PWA with an X-inspired social feed. React 19, TypeScript, Vinext/Vite, Cloudflare Workers, and D1.

## Run locally

```sh
npm ci
# Put a random 32-byte hex HN_SESSION_KEY in the ignored .dev.vars file.
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_equal_lockjaw.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_massive_colossus.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_tan_mystique.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0003_shocking_human_cannonball.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0004_concerned_menace.sql
npm run dev -- --host 127.0.0.1 --port 5173
```

Restart the preview after rebuilding; a running Worker can retain an older generated module manifest.

Apply the migration only once to each database. Subsequent schema changes require a new Drizzle migration. Hosted Sites deployments apply their own migrations. Production needs the same key configured as a server-side Sites secret. Key rotation can be staged by setting `HN_SESSION_KEY` to the new random 32-byte hex key and `HN_SESSION_KEY_PREVIOUS` to the old key; cookies and push-device records are re-sealed with the current key as they are read. Remove the previous key after migration; ciphertext sealed with a retired key will no longer decrypt.

## Rate limiting

An optional Cloudflare Workers Rate Limiting binding named `HACX_RATE_LIMIT` adds per-IP quotas to HN reads, previews, reader fetches, and account routes, plus per-session quotas when a session cookie is present. Denied requests return `429` with `Retry-After: 60`. Without the binding, requests proceed unchanged, including local development. Configure a Cloudflare Rate Limiting binding in the deployment's Worker configuration with a unique namespace ID and the desired limit/period, then bind it as `HACX_RATE_LIMIT`; choose thresholds appropriate to the account actions and read traffic. No binding is required for local use. Example configuration shape (use your own namespace ID and policy):

```toml
[[unsafe.bindings]]
type = "ratelimit"
name = "HACX_RATE_LIMIT"
namespace_id = "<configured namespace id>"
simple = { limit = 100, period = 60 }
```

## Browser journeys

Run `npx playwright install chromium` once, then `npm run test:e2e` (Chromium). WebKit is optional: install with `npx playwright install webkit` and run with `HACX_E2E_WEBKIT=1 npm run test:e2e`. The offline fixture server binds to loopback on port 4179 and serves HN-shaped read data. Playwright passes `HACX_HN_FIXTURE_URL` into the dev Worker as a binding (shell variables alone are not Worker bindings); the build config only adds it for the e2e dev server, never production builds. The fixture rejects non-loopback clients and every non-GET request. It performs no Hacker News calls or writes.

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
- `components/settings.tsx`, `components/device-alerts.tsx`, `dialogs.tsx`: preferences, device notification lifecycle, account sign-in, posting.
- `lib/client.ts`: public-data cache, durable sync queue, and local-storage helpers.
- `lib/navigation.ts`: feed validation, canonical view URLs, and the non-secret Home preference cookie.
- `lib/hn.ts`, `hn-forms.ts`: public HN data and parsing for user-directed account actions.
- `lib/account.ts`, `session-crypto.ts`: same-origin checks, bounded request parsing, opaque sessions and AES-GCM encryption.
- `app/api/hn`: public reads from HN Firebase and Algolia search.
- `app/api/notifications`, `lib/reply-search.ts`, `lib/notification-batch.ts`: owner-bound reply discovery across HN contribution history, verified against HN, with resumable scans and stable pagination.
- `app/api/account`: HN sign-in, logout, vote state and votes.
- `app/api/account/publish`, `lib/hn-publication.ts`, `lib/publication-store.ts`: send-once publication attempts, read-only reconciliation, and durable receipts.
- `app/api/account/manage`, `lib/hn-manage.ts`, `lib/hn-management.ts`: author permissions, raw edit forms, conflict checks, and single-send edits/deletions with upstream verification.
- `app/api/social`: Hacx library, preferences, follows, quotes and reposts.
- `db/schema.ts`, `drizzle/`: durable data and schema migrations.
- `public/sw.js`: public content and shell caching; never caches account or personal-state endpoints.
- `lib/web-push.ts`, `lib/push-client.ts`, `public/push-store.js`: encrypted Web Push transport and shared foreground/background device receipts. Implementation and deployment status: [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md).

Offline cache storage is optional. Cache read, write, quota, and cleanup failures cannot replace a successful network response; writes run in the service worker's background lifetime. Eviction preserves the launch shell. Previously cached public content remains available during network failures, while account, personal-state, and explicit fresh requests bypass the public cache.

## Account model

HN's official API is read-only. Hacx forwards human-initiated login and account actions through HN's web forms. It never stores passwords. The HN session cookie is encrypted at rest; a random, hashed, HttpOnly cookie identifies the browser session. HN's permission, moderation and posting rules remain authoritative. Rejected writes preserve drafts. Author edits/deletions require upstream state confirmation. Submissions/replies use durable, content-bound publication receipts. A redirect alone never proves a new publication; confirmation checks a new owned record and matching content. Existing article redirects are reported separately. Receipts store a request fingerprint and status, without draft text or HN credentials. Closing the composer preserves its attempt ID; reopening checks the existing attempt rather than sending again. A status check reserves a missing attempt ID as not-sent so a late request cannot subsequently send it. Starting a different attempt after an uncertain result requires an explicit duplicate-risk review. Link and text drafts are separate modes, with inactive content preserved. Older clients must reload before publishing.

Author controls appear only when HN currently exposes them. Edits load HN’s original form text, keep a device-local draft per account/item, and detect changes elsewhere before overwriting. Deletion requires an explicit confirmation and a verified upstream deleted state. Confirmed changes update retained screens without resetting their reading context; later public reads replace those updates. Deleted comment placeholders preserve surviving descendants. Saved bookmark/history copies receive confirmed changes too, with reading position preserved.

Guest library entries are device-local. Signed-in entries sync through D1 with a durable offline queue. Queue entries are bound to the expected username so an account switch cannot apply another user's pending changes. Acknowledged server state replaces the account cache after queued changes flush, so another device’s deletions stay deleted. Guest imports are consumed only after confirmation and resume after failures. Private sync reads carry the expected username. Hacx quotes/reposts are separate from HN submissions.

Navigation retains visited main tabs, each visited Home feed’s loaded pages and reading position, and the four most recent discussion/profile screens. Hidden Home feeds pause their effects and polling. Feed choice survives reloads and new launches through explicit URLs and a non-secret preference cookie; public startup feeds render on the server. Account switches and full reloads reset the in-memory screen cache. Older details reopen through the public-data cache and reading history.

Publishing preserves loaded feed/profile pages and expanded replies. Feed checks update existing metadata and offer new posts explicitly instead of replacing the reading order. Own-profile activity queues new contributions above retained pages. Discussions refresh after HN replies, while submissions and Hacx quotes leave unrelated conversations intact. Reply and profile pagination track requested IDs so inserted or hidden records cannot shift an offset and skip content. Opening a comment as a thread renders its direct children only once.

Article previews use actual source images and descriptions when available. Missing or broken images leave a compact source link, without generated posters or another copy of the headline. Source links retain keyboard focus, external-link semantics, a minimum 44px target, and long-domain truncation. Compact feed hides media and descriptions; both themes use the existing colour tokens.

Typography uses a platform UI font stack instead of externally hosted fonts, following [WebKit's system-font guidance](https://webkit.org/blog/3709/using-the-system-font-in-web-content/). Posts show the HN author once beside the timestamp. Reading text is 15px, author names 14px, and post metadata 13px. Search, sign-in and composer fields use at least 16px text. Phone search filters occupy separate rows; post and comment actions have 44px minimum heights. Search inputs expose their keyboard intent. Clearing Explore updates the URL and remembered query without moving focus away from the input; Enter in the library's live filter dismisses focus.

## Verification limits

The 7 November voting check passed 183 unit tests, typechecking, a production build, and nine local Worker HTTP checks. Vote reads require the expected account, and client results are fenced by account and session epoch. A synthetic browser fixture verified existing poll selections, confirmed score changes, pending controls, account-specific selection state, error recovery, and keyboard focus after Retry. The fixture forwarded no HN writes; authenticated voting remains unverified.

`node scripts/test-push-store.mjs` serves an isolated browser harness at `http://127.0.0.1:3204/` for IndexedDB transactions and the module service-worker protocol-version-2 handshake. It uses disposable identities on that test origin, cleans its database/registration/cache, and does not request notification permission or create a push subscription. Harness coverage is not proof of real OS notification delivery. Background implementation and production evidence gaps are summarized in [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md).

Public read endpoints, security boundaries, form parsing, encryption, responsive layout, bookmark flows and archive search can be tested without credentials. A real HN sign-in and user-authorized votes/replies/submissions still require manual account verification. No test should post to HN merely to obtain a green check. Native installation and behavior must also be checked on physical iPhone/Android devices; desktop viewport checks do not prove those behaviors.

Earlier isolated browser and fixture checks covered retained navigation state, offline-cache fallback, article rendering, typography and touch-target sizing at desktop phone-sized viewports. They do not establish installed PWA behavior or physical-device continuity. Real HN account actions and physical-device behavior remain unverified. These historical observations are not a current acceptance run; the last all-unit run passed 177 tests before recent URL changes, and the root project will rerun it. No later result is claimed here.

Reply discovery scans submitted contribution IDs in resumable batches. Candidates come from Algolia and are checked against HN for ownership and moderation; indexing delays or inaccessible pages can delay or limit discovery. Foreground alerts poll while Hacx is open; background push is implemented but production delivery is not configured. See [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md) for current implementation and evidence gaps. Source previews fetch metadata from a restricted set of public hosts; other sources use a link card. Author forms, publication matching, lost-response recovery, concurrent attempts, and confirmation logic have structural fixture coverage. Authenticated HN forms and real mutations have not been exercised with a real account. An unmatched upstream result may leave a publication pending; checks never resend it. Other HN account-management and moderation actions remain unimplemented. See `PRODUCT.md` for scope and verification requirements.

## Hosting

`.openai/hosting.json` binds this checkout to its private Sites project. Preserve the project ID. Use the Sites skill's source workflow to push the exact checked source, package it, save a version and deploy. Do not put secrets in the hosting manifest or Git.
