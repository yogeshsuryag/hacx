# Background reply alerts

## Implemented

- Settings provides separate controls for foreground reply alerts and background push. Background opt-in requests permission from the user action, verifies service-worker protocol version 2, serializes native subscription changes, binds registration to the signed-in HN session, and commits the local enabled state with an expected revision. Disable fences late operations before revocation/unsubscribe and closes displayed reply notifications. Foreground OS alerts are suppressed while background alerts are enabled.
- `public/push-store.js` is shared by the page and module service worker. It stores account/device state and shared foreground/background reply receipts, supports bulk receipt reads/writes, and uses revision-checked identity and enable operations to fence stale account responses. Corrupt or unavailable storage fails closed. The service worker validates the payload and local account/device state, verifies the current session through the private account API, rechecks state after verification, serializes push events, and records successful displays.
- Active settings refresh on focus, online, service-worker controller changes, and cross-tab push changes. Account identity reconciliation uses authoritative account responses and captured revisions so stale responses cannot replace newer state.
- `drizzle/0004_concerned_menace.sql` adds session-bound push-operation revisions with cascading session cleanup. Device registrations and encrypted subscriptions are bound to active Hacx sessions; logout and session expiry remove them.
- The protected dispatch endpoint, encrypted Web Push transport, resumable discovery/outbox, retry handling, and scheduled-only Worker are implemented. Dispatch requires configured secrets and `PUSH_ENABLED=true`; production alerts remain disabled. The scheduler is not deployed and actual Cron execution is unverified.

## Verification and limits

On 7 November, the combined checkout passed 180 unit tests, typechecking, a production build, and nine local Worker HTTP checks. The real IndexedDB/module-service-worker harness passed all sixteen checks, including shared receipt batches and the version 2 handshake, without changing notification permission or creating a subscription. A read-only account fixture verified cached Settings refresh, service-error recovery, and restored keyboard focus after Retry. Explore checks verified filter deep links, reload, browser back, and unsubmitted-draft retention across filters and tab navigation.

No real HN login, live push delivery, OS notification, physical phone behavior, hosted dispatch, or production Cron execution has been verified. Do not request notification permission or create a subscription merely to test.

Cloudflare signup is complete; OAuth consent is pending. CLI authorization, secrets, scheduler deployment, and production configuration are not complete. Keep credentials outside Git and preserve the existing HN session key.

## Remaining evidence and deployment work

1. Verify real HN sign-in/account-switch behavior when credentials are available; no public test posts or replies.
2. Complete user-authorized OAuth consent, then obtain only the required Wrangler access. Provision VAPID keys and a separate random 32-byte hex dispatch key outside Git. Configure Site secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `PUSH_DISPATCH_KEY`; preserve `HN_SESSION_KEY`.
3. Configure the scheduler's `HACX_DISPATCH_KEY` to match `PUSH_DISPATCH_KEY` and its supported private-Site access credential as `HACX_SITE_ACCESS`. Keep values out of files, arguments, and logs. Verify the Site credential's unattended validity; local authoring-session success is not sufficient.
4. Deploy `scheduler/wrangler.json` and read back Worker and Cron configuration. Once the complete path is configured, set Site `PUSH_ENABLED=true` so dispatch can run; verify an authenticated dispatch and `push_state.checked`, then a later heartbeat caused by an actual Cron event. Disable the flag if verification fails. The settings offer background setup only while the dispatch heartbeat is less than five minutes old.
5. Verify user-enabled delivery and OS behavior on desktop, Android, and iPhone. Report only platforms actually exercised. Provider acceptance alone does not prove device delivery.

## Delivery semantics

The shared HN stream avoids per-account polling. Each batch scans up to twelve new IDs and four missing-ID retries, reads their parents, and attempts up to four queued deliveries; the worst-case external-request budget is 45. Backlogs continue on later batches or ticks. Registration starts at the latest HN ID, excluding historical alerts. Cursor rewinds and unique device/reply receipts handle registration races. Logout, expiry, account rebinding, and post-decryption ownership checks fence queued delivery.

OS alerts expire after 24 hours; in-app reply history is separate. Transient provider failures back off and expired subscriptions are removed. If provider acceptance succeeds but the D1 receipt is lost, a send may be retried. Stable notification tags reduce duplicate displays, but exactly-once delivery is not guaranteed.
