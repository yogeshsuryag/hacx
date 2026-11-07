# Hacx reply scheduler

Scheduled-only Worker for the existing private Hacx Site. There is no public fetch handler, workers.dev URL or preview URL. Cron is every two minutes (UTC); each tick drains at most eight resumable dispatch batches. The Site stores cursors, leases, retries and receipts in D1. Logs contain counts and generic errors, never subscription material or credentials.

## Provision and verify

Cloudflare signup, Wrangler authorization, Worker deployment, and secret provisioning are complete. Cron is registered as `*/2 * * * *`. On 7 November at 10:10:40 UTC, scheduler version `15069e47-abfa-44bf-a437-f176369d8344` completed an automatic invocation and advanced the Site's D1 heartbeat. It had no subscribed devices, so this verifies unattended dispatch rather than notification delivery. Worker and preview URLs are disabled. Preserve the private Site audience and avoid paid-plan purchases. Read current state before repeating setup; preserve the configured keys.

1. Generate VAPID keys once outside Git. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and a separate random 32-byte hex `PUSH_DISPATCH_KEY` through Sites runtime secrets. Preserve `HN_SESSION_KEY`.
2. Obtain supported private Site service access from `get_site`. Its `siwc_bypass_bearer_token` goes only to the exact Hacx Site as `OAI-Sites-Authorization`. Verify its unattended validity; a local authoring-session success does not establish durability. Keep all credential values out of files, arguments and logs.
3. Complete OAuth consent, then authorize Wrangler in the intended user account with the required Worker scopes. Deploy using `scheduler/wrangler.json`; configure Worker secrets `HACX_DISPATCH_KEY` (same value as the Site's `PUSH_DISPATCH_KEY`) and `HACX_SITE_ACCESS` (the supported Site credential) through hidden stdin. Read back the Worker and Cron configuration. Dry-run bundling alone does not prove registration.
4. Set the Site's `PUSH_ENABLED=true` only after the complete path is ready. Execute an authenticated dispatch using the scheduler's intended service access, and read back `push_state.checked`. Observe an actual Cron event and a newer persisted heartbeat. Account settings only offer background setup while that heartbeat is less than five minutes old.
5. Verify real, user-enabled delivery on desktop, Android and iPhone. Never grant notification permission just for a test or publish test HN contributions. Only claim the platforms actually exercised.

## Delivery semantics

The shared HN stream avoids per-account polling. Each batch scans up to twelve new IDs and four missing-ID retries, reads their parents, and attempts up to four queued deliveries. The worst-case external-request budget is 45, below the [free-plan limit of 50](https://developers.cloudflare.com/changelog/post/2026-02-11-subrequests-limit/). Any backlog continues on subsequent batches or Cron ticks.

Registration records the latest HN ID, excluding historical alerts. If a concurrent scan overtakes registration, registration rewinds the cursor and invalidates its lease; unique device/reply receipts suppress duplicate jobs. Logout, expiry and account rebinding invalidate queued ownership. Delivery rechecks account, session and lease after decryption. Requests already handed to a provider can still arrive, so the service worker must also reject payloads for another account or registration.

OS alerts are fresh for 24 hours; unresolved IDs and queued work expire after that window. In-app reply history remains separate. Transient provider failures back off; expired subscriptions are removed. A successful provider response followed by a lost D1 receipt can cause another send. Stable tags reduce duplicate visible alerts once the service worker applies them; exactly-once delivery is not guaranteed. A provider acceptance is not proof of device delivery.
