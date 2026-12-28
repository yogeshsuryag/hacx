# Hacx

A responsive Hacker News client and installable PWA with an X-inspired social feed. React 19, TypeScript, Vinext/Vite, Cloudflare Workers, and D1.

## Run locally

```sh
npm ci
# Put a random 32-byte hex HN_SESSION_KEY in the ignored .dev.vars file.
npm run build
# For a fresh local database, apply every migration in order.
(for migration in drizzle/[0-9]*.sql
do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration" || exit 1
done) &&
npm run dev -- --host 127.0.0.1 --port 5173
```

Restart the preview after rebuilding; a running Worker can retain an older generated module manifest.

For an existing local database, apply only the SQL files you have yet to run. Compare notes requires `drizzle/0010_compare_notes.sql`. Find uses `drizzle/0011_find_profiles.sql` and `drizzle/0012_connections.sql` in that order. Subsequent schema changes require a new Drizzle migration. Hosted Sites deployments apply their own migrations. Production needs the same key configured as a server-side Sites secret. Key rotation can be staged by setting `HN_SESSION_KEY` to the new random 32-byte hex key and `HN_SESSION_KEY_PREVIOUS` to the old key; cookies and push-device records are re-sealed with the current key as they are read. Remove the previous key after migration; ciphertext sealed with a retired key will no longer decrypt.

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

Run `npx playwright install chromium` once, then `npm run test:e2e` (Chromium). WebKit is optional: install with `npx playwright install webkit` and run with `HACX_E2E_WEBKIT=1 npm run test:e2e`.

Both servers bind to loopback and use fixed ports that can be overridden to avoid collisions: `HACX_E2E_FIXTURE_PORT` (default `4179`) for the offline fixture and `HACX_E2E_APP_PORT` (default `5173`) for the dev app. Playwright starts both automatically. The verified Chromium run uses:

```sh
HACX_E2E_FIXTURE_PORT=4313 HACX_E2E_APP_PORT=5313 npm run test:e2e
```

Playwright passes `HACX_HN_FIXTURE_URL` into the dev Worker as a binding (shell variables alone are not Worker bindings); the build config only adds it for the e2e dev server, never production builds. The fixture rejects non-loopback clients and every non-GET request. It performs no Hacker News calls or writes, so the journeys generate zero live HN requests.

## Check

```sh
npm test
npm run typecheck
npm run test:http     # running local preview required; HACX_BASE_URL can override the origin
npm run test:storage  # running local preview required
npm run build
npm run test:e2e      # see Browser journeys above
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

## Reading and private exchanges

Reading mode builds its contents menu from article headings. The reader remembers paragraph positions for up to 40 unfinished articles per account on this device. Finishing an article clears its saved position.

Compare notes pairs two signed-in readers who each write about the same story. They see both notes and usernames only after matching. The exchange supports up to 40 alternating replies. Reopen it from Notifications or the story. Leaving deletes the exchange for both readers. Blocking deletes all exchanges with that reader and prevents future matches.

Hacx stores submitted notes in D1 and never posts them to Hacker News. Up to ten unsent drafts stay in memory in the current tab. Reloading or switching accounts clears them. The tests in `tests/note-exchanges.test.ts` use local SQLite, and `tests/e2e/compare-notes.spec.ts` uses fixture accounts and simulated replies.

## Account model

HN's official API is read-only. Hacx forwards human-initiated login and account actions through HN's web forms. It never stores passwords. The HN session cookie is encrypted at rest; a random, hashed, HttpOnly cookie identifies the browser session. HN's permission, moderation and posting rules remain authoritative. Rejected writes preserve drafts. Author edits/deletions require upstream state confirmation. Submissions/replies use durable, content-bound publication receipts. A redirect alone never proves a new publication; confirmation checks a new owned record and matching content. Existing article redirects are reported separately. Receipts store a request fingerprint and status, without draft text or HN credentials. Closing the composer preserves its attempt ID; reopening checks the existing attempt rather than sending again. A status check reserves a missing attempt ID as not-sent so a late request cannot subsequently send it. Starting a different attempt after an uncertain result requires an explicit duplicate-risk review. Link and text drafts are separate modes, with inactive content preserved. Older clients must reload before publishing.

Author controls appear only when HN currently exposes them. Edits load HN’s original form text, keep a device-local draft per account/item, and detect changes elsewhere before overwriting. Deletion requires an explicit confirmation and a verified upstream deleted state. Confirmed changes update retained screens without resetting their reading context; later public reads replace those updates. Deleted comment placeholders preserve surviving descendants. Saved bookmark/history copies receive confirmed changes too, with reading position preserved.

Guest library entries are device-local. Signed-in entries sync through D1 with a durable offline queue. Queue entries are bound to the expected username so an account switch cannot apply another user's pending changes. Acknowledged server state replaces the account cache after queued changes flush, so another device’s deletions stay deleted. Guest imports are consumed only after confirmation and resume after failures. Private sync reads carry the expected username. Hacx quotes/reposts are separate from HN submissions.

Navigation retains visited main tabs, each visited Home feed’s loaded pages and reading position, and the four most recent discussion/profile screens. Hidden Home feeds pause their effects and polling. Feed choice survives reloads and new launches through explicit URLs and a non-secret preference cookie; public startup feeds render on the server. Account switches and full reloads reset the in-memory screen cache. Older details reopen through the public-data cache and reading history.

Publishing preserves loaded feed/profile pages and expanded replies. Feed checks update existing metadata and offer new posts explicitly instead of replacing the reading order. Own-profile activity queues new contributions above retained pages. Discussions refresh after HN replies, while submissions and Hacx quotes leave unrelated conversations intact. Reply and profile pagination track requested IDs so inserted or hidden records cannot shift an offset and skip content. Opening a comment as a thread renders its direct children only once.

Article previews use actual source images and descriptions when available. Missing or broken images leave a compact source link, without generated posters or another copy of the headline. Source links retain keyboard focus, external-link semantics, a minimum 44px target, and long-domain truncation. Compact feed hides media and descriptions; both themes use the existing colour tokens.

Typography uses a platform UI font stack instead of externally hosted fonts, following [WebKit's system-font guidance](https://webkit.org/blog/3709/using-the-system-font-in-web-content/). Posts show the HN author once beside the timestamp. Reading text is 15px, author names 14px, and post metadata 13px. Search, sign-in and composer fields use at least 16px text. Phone search filters occupy separate rows; post and comment actions have 44px minimum heights. Search inputs expose their keyboard intent. Clearing Explore updates the URL and remembered query without moving focus away from the input; Enter in the library's live filter dismisses focus.

## Verification limits

An earlier checkout passed 246 unit tests (`npm test`), TypeScript typechecking, and a production build, plus 41 Chromium journeys (`npm run test:e2e`) against the offline fixture. The HTTP and storage suites need a running local preview and were not part of that run. Vote reads require the expected account, and client results are fenced by account and session epoch. A synthetic browser fixture verified existing poll selections, confirmed score changes, pending controls, account-specific selection state, error recovery, and keyboard focus after Retry. The fixture forwarded no HN writes; authenticated voting remains unverified.

`node scripts/test-push-store.mjs` serves an isolated browser harness at `http://127.0.0.1:3204/` for IndexedDB transactions and the module service-worker protocol-version-2 handshake. It uses disposable identities on that test origin, cleans its database/registration/cache, and does not request notification permission or create a push subscription. Harness coverage is not proof of real OS notification delivery. Background implementation and production evidence gaps are summarized in [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md).

Public read endpoints, security boundaries, form parsing, encryption, responsive layout, bookmark flows and archive search can be tested without credentials. A real HN sign-in and user-authorized votes/replies/submissions still require manual account verification. No test should post to HN merely to obtain a green check. Native installation and behavior must also be checked on physical iPhone/Android devices; desktop viewport checks do not prove those behaviors.

Earlier isolated browser and fixture checks covered retained navigation state, offline-cache fallback, article rendering, typography and touch-target sizing at desktop phone-sized viewports. They do not establish installed PWA behavior or physical-device continuity. Real HN account actions and physical-device behavior remain unverified. These are historical observations, not a current acceptance run; only the 246-test unit run, typecheck, build and 41-journey Chromium run reported above were executed for this checkout.

Reply discovery scans submitted contribution IDs in resumable batches. Candidates come from Algolia and are checked against HN for ownership and moderation; indexing delays or inaccessible pages can delay or limit discovery. Foreground alerts poll while Hacx is open. Background Web Push is implemented end to end: the protected dispatch endpoint, encrypted transport, resumable discovery/outbox and the Cloudflare Worker Cron (`*/2 * * * *`) are in place, with a verified private dispatch heartbeat and an unattended Cron invocation that advanced the D1 heartbeat. Those batches were empty (no subscribed device), so no provider delivery or OS notification was observed. Real HN sign-in, live push delivery and physical-phone behavior remain unverified. See [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md) for the full push status, credentials scope and evidence gaps. Source previews fetch metadata from a restricted set of public hosts; other sources use a link card. Author forms, publication matching, lost-response recovery, concurrent attempts, and confirmation logic have structural fixture coverage. Authenticated HN forms and real mutations have not been exercised with a real account. An unmatched upstream result may leave a publication pending; checks never resend it. Other HN account-management and moderation actions remain unimplemented. See `PRODUCT.md` for scope and verification requirements.

## Hosting

Two deployment paths are supported. Neither is performed by this repository automatically; deploy only on explicit approval.

- **ChatGPT Sites** (this checkout's default build): `.openai/hosting.json` binds the checkout to its private Sites project. Preserve the project ID. Use the Sites skill's source workflow to push the exact checked source, package it, save a version and deploy. `npm run build` targets this path. Do not put secrets in the hosting manifest or Git.
- **Your own Cloudflare account:** follow [docs/HOSTING.md](docs/HOSTING.md). Create the D1 database and copy its UUID into `wrangler.app.jsonc` (keep the binding name `DB`), apply migrations with `npx wrangler d1 migrations apply DB --remote --config wrangler.app.jsonc`, then build with `HACX_TARGET=cloudflare HACX_D1_DATABASE_ID='<D1 UUID>' npm run build` (this skips the Sites plugins and `.openai/hosting.json`). Set secrets with `wrangler secret put` from stdin and never place values in Git, arguments or logs. Run `npx wrangler deploy --dry-run --config wrangler.app.jsonc` before the real deploy. The app Worker serves `workers.dev` initially; set `HACX_ORIGIN` to its exact HTTPS URL for Cron push deliveries and metadata, then enable `PUSH_ENABLED` only after the origin is verified. The app Worker's Cron replaces the retired separate `scheduler/` Worker; do not deploy both.

## Find and introductions

Open `/feed?view=find`. The public directory starts empty. An exact `q=%40username` opens a listing, and `tab=inbox` and `tab=saved` show account-specific views. Publishing a listing is independent of following, profile edits and HN activity. Introductions are limited to ten pending and twenty per rolling day per sender.

Exercise both sides with `node --test tests/find.test.ts tests/connections.test.ts` and `npm run test:e2e -- find.spec --workers=1`. Find journeys use disposable SQLite data, fixture authentication and local browser routes. Never publish fake profiles or send real introductions for verification.
