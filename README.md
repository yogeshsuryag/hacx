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
- `app/api/account`: HN sign-in, logout, vote state and votes.
- `app/api/account/publish`, `lib/hn-publication.ts`, `lib/publication-store.ts`: send-once publication attempts, read-only reconciliation, and durable receipts.
- `app/api/account/manage`, `lib/hn-manage.ts`, `lib/hn-management.ts`: author permissions, raw edit forms, conflict checks, and single-send edits/deletions with upstream verification.
- `app/api/social`: Hacx library, preferences, follows, quotes and reposts.
- `db/schema.ts`, `drizzle/`: durable data and schema migrations.
- `public/sw.js`: public content and shell caching; never caches account or personal-state endpoints.
- `lib/web-push.ts`: validated, encrypted Web Push transport; closed-app integration remains in progress in [BACKGROUND_ALERTS.md](BACKGROUND_ALERTS.md).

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

`node scripts/test-push-store.mjs` serves an isolated browser harness at `http://127.0.0.1:3204/`. Run its storage checks to exercise real IndexedDB transactions and the module service-worker handshake. It uses disposable identities on that test origin, cleans its database/registration/cache, and never requests notification permission or creates a push subscription. It does not establish real notification delivery.

Public read endpoints, security boundaries, form parsing, encryption, responsive layout, bookmark flows and archive search can be tested without credentials. A real HN sign-in and user-authorized votes/replies/submissions still require manual account verification. No test should post to HN merely to obtain a green check. Native installation and behavior must also be checked on physical iPhone/Android devices; desktop viewport checks do not prove those behaviors.

The 6 November continuity check used the production build with an isolated loopback HN fixture: 48 retained feed rows, own-profile pagination beyond 48 contributions, expanded/collapsed nested replies, and all 107 comment rows without duplicates after a reply. Native button input preserved the feed's visible item and pixel offset across publication/back; explicit refresh showed new content at a 390×844 viewport without horizontal overflow. Locator/browser-back automation intermittently remounted the whole document, so those runs do not establish continuity. Physical-device behavior and real HN writes remain unverified.

The 7 November offline check loaded a real HN discussion in the production preview, stopped the preview server, reloaded its deep link with 25 cached comments, and returned to a feed with 24 cached posts. A failed fresh request retained the discussion; restarting the server and refreshing returned HTTP 200 with the comments still present. This simulates an unavailable origin, not the OS offline state or installed behavior on a physical phone. Service-worker regression tests exercise storage denial, quota errors, slow writes, offline shell fallback, eviction, and private-response exclusions.

The 7 November article-preview check compared a real no-image post before and after, then used isolated fixtures for actual images, broken images, long domains, keyboard focus, Compact feed, and dark appearance. At a 390×844 viewport the fixtures had no horizontal overflow and real images kept their 170px media area. Mobbin reference search required a paid plan, so this change follows the user's instruction to remove redundant decoration and text; it is not a verified comparison with current X screens. Physical-device behavior remains unverified.

The 7 November typography check used guest and signed-in fixtures with writes blocked. At a 320px viewport, search fields and filters computed to 16px, filters and post/comment actions reached 44px, and no horizontal overflow appeared. Sign-in fields computed to 16px; composer title/text/URL fields computed to 17/16/16px. Clear-search focus and an empty query survived reload and tab switching. Link and text drafts survived closing and reopening the composer. These desktop viewport checks do not establish iPhone keyboard zoom, virtual-keyboard behavior, or physical-device font rendering; those still require device verification.

Reply discovery scans all submitted contribution IDs in resumable batches and offers older replies. Candidates come from Algolia’s index and are checked against HN for ownership and moderation; indexing delays can delay discovery, and inaccessible index pages produce an error rather than a complete-history claim. Progress is preserved visually during scans; interrupted scans restart the current page. Reply alerts poll while Hacx is open with a five-minute overlap and deduplication. A fresh visit establishes a recent baseline rather than delivering a backlog of OS alerts; the in-app list covers older indexed activity. Background Web Push delivery and reader mode are not configured. Source previews fetch metadata from a restricted set of public hosts; other sources use a link card. Author forms, publication matching, lost-response recovery, concurrent attempts, and confirmation logic have structural fixture tests. Authenticated HN forms and real mutations have not been exercised with a real account. Index delays, unavailable edit forms, or an unmatched upstream result may leave a publication pending; checks never resend it. Other HN account-management and moderation actions remain unimplemented. See `PRODUCT.md` for scope and verification requirements.

## Hosting

`.openai/hosting.json` binds this checkout to its private Sites project. Preserve the project ID. Use the Sites skill's source workflow to push the exact checked source, package it, save a version and deploy. Do not put secrets in the hosting manifest or Git.
