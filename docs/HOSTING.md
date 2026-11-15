# Hosting Hacx on your Cloudflare account

This is an owner-run, code-only setup guide. It does not deploy anything automatically. The app Worker serves `workers.dev` initially; set `HACX_ORIGIN` to its HTTPS URL for Cron push deliveries and metadata. A custom domain can be attached later and the same setting updated.

## 1. Prepare the Worker and D1

Install Wrangler dependencies with `npm ci`, then authenticate Wrangler interactively in the Cloudflare account that will own Hacx:

```sh
npx wrangler login
npx wrangler d1 create hacx
```

Copy the returned database UUID into `d1_databases[0].database_id` in `wrangler.app.jsonc`. Keep the binding name `DB`. The all-zero UUID is a documented placeholder, not a valid production database ID.

Apply the existing migrations to the new remote database in order:

```sh
npx wrangler d1 migrations apply DB --remote --config wrangler.app.jsonc
```

## 2. Build for Cloudflare

Use the same D1 UUID for Vinext's generated Worker config:

```sh
HACX_TARGET=cloudflare HACX_D1_DATABASE_ID='<D1 UUID>' npm run build
```

The Cloudflare target skips Sites plugins and `.openai/hosting.json`. The default `npm run build` remains the ChatGPT Sites build.

## 3. Set Worker values without putting secrets in Git

Set the public origin to the `workers.dev` URL Cloudflare assigns after deployment (or the custom domain later). Configure values through Wrangler's stdin interface; shell history contains only the variable name, not its value. For example:

```sh
printf '%s' "$HN_SESSION_KEY" | npx wrangler secret put HN_SESSION_KEY --config wrangler.app.jsonc
printf '%s' "$VAPID_PUBLIC_KEY" | npx wrangler secret put VAPID_PUBLIC_KEY --config wrangler.app.jsonc
printf '%s' "$VAPID_PRIVATE_KEY" | npx wrangler secret put VAPID_PRIVATE_KEY --config wrangler.app.jsonc
printf '%s' "$HACX_ORIGIN" | npx wrangler secret put HACX_ORIGIN --config wrangler.app.jsonc
```

For the first deploy, leave `PUSH_ENABLED` unset so Cron cannot send until the origin is verified.

Generate a random 32-byte hex `HN_SESSION_KEY` and a VAPID key pair using the project's existing Web Push tooling. Do not reuse the Sites account's secrets unless intentionally migrating its encrypted sessions and push subscriptions. `PUSH_DISPATCH_KEY` is only for the authenticated diagnostic HTTP dispatch endpoint; Cron calls dispatch logic directly and does not need it. Set it only if diagnostics are needed:

```sh
printf '%s' "$PUSH_DISPATCH_KEY" | npx wrangler secret put PUSH_DISPATCH_KEY --config wrangler.app.jsonc
```

## 4. Review and deploy

After the account owner has reviewed the D1 ID and settings, build and check the bundle before deployment:

```sh
HACX_TARGET=cloudflare HACX_D1_DATABASE_ID='<D1 UUID>' npm run build
npx wrangler deploy --dry-run --config wrangler.app.jsonc
```

Deploy only when explicitly approved:

```sh
npx wrangler deploy --config wrangler.app.jsonc
```

Check the assigned `workers.dev` URL, then update `HACX_ORIGIN` to that exact HTTPS origin so notifications link back to the app, and enable push:

```sh
printf '%s' 'https://<assigned-worker>.workers.dev' | npx wrangler secret put HACX_ORIGIN --config wrangler.app.jsonc
printf '%s' true | npx wrangler secret put PUSH_ENABLED --config wrangler.app.jsonc
```

Cron runs every two minutes. Verify the Worker and Cron configuration in Cloudflare before enabling push for users. No deployment, account authorization, secret setup, or live push delivery is performed by this guide.

## Legacy scheduler

`scheduler/` is the retired separate-Worker implementation for ChatGPT Sites. New deployments should use `worker/index.ts` and `wrangler.app.jsonc`; do not deploy the legacy scheduler alongside app Cron unless intentionally operating an older Site setup.
