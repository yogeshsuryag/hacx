# Background reply alerts

## Implemented

- Settings provides separate controls for foreground reply alerts and background push. Background opt-in requests permission from the user action, verifies service-worker protocol version 2, serializes native subscription changes, binds registration to the signed-in HN session, and commits the local enabled state with an expected revision. Disable fences late operations before revocation/unsubscribe and closes displayed reply notifications. Foreground OS alerts are suppressed while background alerts are enabled.
- `public/push-store.js` is shared by the page and module service worker. It stores account/device state and shared foreground/background reply receipts, supports bulk receipt reads/writes, and uses revision-checked identity and enable operations to fence stale account responses. Corrupt or unavailable storage fails closed. The service worker validates the payload and local account/device state, verifies the current session through the private account API, rechecks state after verification, serializes push events, and records successful displays.
- Active settings refresh on focus, online, service-worker controller changes, and cross-tab push changes. Account identity reconciliation uses authoritative account responses and captured revisions so stale responses cannot replace newer state.
- `drizzle/0004_concerned_menace.sql` adds session-bound push-operation revisions with cascading session cleanup. Device registrations and encrypted subscriptions are bound to active Hacx sessions; logout and session expiry remove them.
- The protected dispatch endpoint, encrypted Web Push transport, resumable discovery/outbox, retry handling, and scheduled-only Worker are implemented. The scheduler runs `*/2 * * * *`, its secrets and the Site VAPID/dispatch secrets are configured, and `PUSH_ENABLED=true` is active. An actual scheduled invocation and its persisted heartbeat were verified.

## Verification and limits

On 7 November, the combined checkout passed 180 unit tests, typechecking, a production build, and nine local Worker HTTP checks. The real IndexedDB/module-service-worker harness passed all sixteen checks, including shared receipt batches and the version 2 handshake, without changing notification permission or creating a subscription. A read-only account fixture verified cached Settings refresh, service-error recovery, and restored keyboard focus after Retry. Explore checks verified filter deep links, reload, browser back, and unsubmitted-draft retention across filters and tab navigation.

The latest combined check passed 187 automated tests, typechecking, a production build, and nine Worker HTTP checks. A private hosted dispatch returned HTTP 200 and persisted a heartbeat at 10:03:29 UTC. At 10:10:40 UTC, Cloudflare Cron invoked scheduler version `15069e47-abfa-44bf-a437-f176369d8344` successfully and advanced D1 `push_state.checked` to `1794046240159`, without another local request. This verifies stored scheduler credentials and unattended private-Site access. Both were empty batches: no device was subscribed and no provider delivery was attempted. API readback confirmed the Cron expression and disabled Worker/preview URLs.

The first scheduled invocation exposed Workers' unsupported `redirect: "error"` mode. The actual scheduler failed a Workers-runtime regression before the fix and passed afterward. Server fetches now use `manual` and reject non-success statuses, preserving the exact credential destination. Browser-only requests retain their supported redirect policy.

No real HN login, live push delivery, OS notification, or physical phone behavior has been verified. Do not request notification permission or create a subscription merely to test.

Cloudflare signup and Wrangler authorization are complete. The account uses `account:read`, `user:read`, `workers_scripts:write`, and refresh access. The older generic `workers:write` scope did not authorize deployment. Opening Workers & Pages initialized the required account subdomain; the scheduler itself has no public route or workers.dev URL. Keep credentials outside Git and preserve the existing HN session key.

## Remaining evidence and deployment work

1. Verify real HN sign-in/account-switch behavior when credentials are available; no public test posts or replies.
2. Preserve the configured VAPID and dispatch keys and `HN_SESSION_KEY`; keep credential values outside Git, files, arguments, and logs.
3. Verify user-enabled delivery and OS behavior on desktop, Android, and iPhone. Report only platforms actually exercised. Provider acceptance alone does not prove device delivery.

The settings offer background setup only while the dispatch heartbeat is less than five minutes old. Check that guard when diagnosing scheduler or credential failures; a successful tick does not establish permanent credential validity.

## Delivery semantics

The shared HN stream avoids per-account polling. Each batch scans up to twelve new IDs and four missing-ID retries, reads their parents, and attempts up to four queued deliveries; the worst-case external-request budget is 45. Backlogs continue on later batches or ticks. Registration starts at the latest HN ID, excluding historical alerts. Cursor rewinds and unique device/reply receipts handle registration races. Logout, expiry, account rebinding, and post-decryption ownership checks fence queued delivery.

OS alerts expire after 24 hours; in-app reply history is separate. Transient provider failures back off and expired subscriptions are removed. If provider acceptance succeeds but the D1 receipt is lost, a send may be retried. Stable notification tags reduce duplicate displays, but exactly-once delivery is not guaranteed.
