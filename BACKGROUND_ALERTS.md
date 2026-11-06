# Background reply alerts

## Verified state

- Foreground reply alerts exist. Closed-app delivery is not enabled.
- `lib/push-devices.ts` stores encrypted subscriptions bound to active Hacx sessions. Logout cascades deletion; successful sign-in replaces the previous browser session atomically. Rebinding an endpoint requires its existing encryption keys and resets the reply baseline when the account changes. Failed/conflicting registration preserves the previous device.
- `/api/account/push` requires the current owner; mutations also require same-origin JSON. Responses use `no-store`, and the service worker excludes all account APIs. Registration stays disabled until `PUSH_ENABLED=true` and the VAPID/dispatch/session secrets are configured. Enable that flag only after scheduled delivery passes verification.
- On 7 November, all 17 unit-test files, typecheck, build and nine Worker HTTP checks passed. Subscription tests exercise real SQLite migrations, encryption, ownership, expiry, revocation and atomic replacement. An isolated local D1/Worker fixture also verified signed-in state, stale-owner rejection, disabled registration and logout deletion. No real HN login or notification was performed.
- `lib/web-push.ts` validates subscriptions, encrypts with aes128gcm, signs per-call VAPID requests, and classifies provider results. It uses `web-push@4.0.0` request generation with Worker fetch, without global mutable configuration.
- Tests decrypt messages, verify ES256 signatures and audiences, and cover invalid endpoints/keys, redirects, response cleanup, retry limits and secret-safe errors. A local Cloudflare Worker probe also returned `accepted` using ephemeral keys and a fake provider. No real notification was sent.
- Cloudflare signup was observed in the authenticated dashboard on 7 November 2026. The user authorized account creation and scheduler setup. Wrangler is not authorized yet. Password entry, terms acceptance and security-sensitive OAuth consent require a user browser handoff.
- Pi's hosting audit found no proof that Sites registers native Cloudflare Cron Triggers. Local Wrangler support does not prove production registration. Use a separate scheduler in the user's Cloudflare account, preserving the private Hacx Site.

## Remaining work

1. Storage and private API are implemented; verify the successful real HN sign-in/account-switch journey when credentials are available. The local fixture verifies logout, not upstream sign-in.
2. Implement durable discovery and delivery. Planned direction: a shared HN max-item cursor with bounded item/parent reads, retries for temporarily missing items, ownership matching, and a transactional per-device/reply outbox. Skip self-replies and moderated content, avoid registration backlogs, deduplicate, resume bounded batches, retry transient failures and remove expired subscriptions.
3. Add device-aware settings with explicit user permission/subscription actions, truthful foreground fallback and duplicate-alert prevention. Preserve drafts and reading context. Do not grant notification permission merely for a test.
4. Add the protected dispatch endpoint and native scheduler. Provision VAPID/dispatch secrets outside Git, preserving the existing HN session key. Obtain Wrangler authorization with the required scopes once deployable code is ready. Avoid recurring AI tasks for notification ticks.
5. Verify actual scheduled execution and persisted readback, then real delivery on desktop, Android and iPhone. Fake-provider tests do not establish real delivery.

## Sources

- [Web Push library](https://github.com/web-push-libs/web-push): encryption, VAPID and request generation.
- [Cloudflare crypto support](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/): runtime APIs, also exercised locally.
- [WebKit Web Push guidance](https://webkit.org/blog/13878/): Home Screen apps and permission requirements.
- Installed Sites `references/recurring-updates.md` and `references/identity-and-secrets.md`: unattended access and private-site authorization; provider-side native Cron registration remains unproven.
