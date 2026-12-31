---
title: "Staging and validation"
description: "Test the issuer, SDKs and Admin with isolated Cloudflare resources."
slug: "deploy/staging"
---

Use a dedicated staging installation before changing a live application's attestation
provider. This fixture is not part of the production Worker assets. It contains no
production Firebase project configuration, user records, application data or secrets.

## Resources

Use an account you control with an existing workers.dev subdomain. Authenticate
Wrangler securely; do not paste passwords or API tokens into chat or commit them.
Use a unique label for each test installation (for example, `qa20270101`).

- `openclientcheck-stg-<label>-simple`: independent Worker, no D1.
- `openclientcheck-stg-<label>-managed`: separate Worker and dedicated D1
  `openclientcheck-stg-<label>-db`.
- One dedicated Turnstile widget per Worker, restricted to that exact staging hostname.
- Optional separately named Admin Worker, deployed fail-closed and protected by Worker Access before use.

No existing domains, routes, widgets, signing keys, databases or Worker settings
should be modified. For a previously generated local stage configuration, see
[updating its paths](#updating-an-earlier-local-configuration). Do not use production resource IDs. Generated configuration and
secrets stay under the ignored `.openclientcheck-staging/` folder. Analytics and
observability are off. The fixture has a coarse staging-only rate limit in addition
to the issuer's per-app exchange limit; it is not a substitute for abuse testing.

## Prepare and deploy

Run `npm ci` and `npx wrangler whoami`. Confirm the intended account, workers.dev
subdomain and that the proposed Worker, widget and database names do not exist.
Check [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) for the
account's included quotas. Do not upgrade a plan just for this test.

For simple mode, generate the isolated config:

```sh
npm run staging:plan -- --account-id YOUR_ACCOUNT_ID --subdomain YOUR_WORKERS_SUBDOMAIN --label qa20270101 --mode simple
```

For managed mode first create the dedicated D1 database in the selected account.
Verify its name and UUID in `wrangler d1 list --json`, then generate the config:

```sh
CLOUDFLARE_ACCOUNT_ID=YOUR_ACCOUNT_ID npx wrangler d1 create openclientcheck-stg-qa20270101-db
npm run staging:plan -- --account-id YOUR_ACCOUNT_ID --subdomain YOUR_WORKERS_SUBDOMAIN --label qa20270101 --mode managed --db-id DEDICATED_STAGING_D1_UUID
```

For either mode, run the plan's printed commands only after checking every target
against the newly created resources. In managed mode apply native D1 migrations
and seed the single synthetic app from the generated SQL file. The seed now uses
the same atomic, one-time enrollment as the Deploy to Cloudflare button. Always
use a fresh stage database; never reuse an unrelated app registry. The generator
does not provision or deploy anything by itself.

Create a new managed Turnstile widget with the exact staging hostname and no
pre-clearance. See [Turnstile CLI setup](https://developers.cloudflare.com/turnstile/spin/).
Save the create command's JSON to a private file under the generated staging
directory with `umask 077`; do not display the secret. If the installed CLI
does not support widget creation, use the dashboard or approved account API.
Confirm the widget's exact hostname, mode and key pair before binding it.

```sh
npm run staging:secrets -- --config .openclientcheck-staging/qa20270101-simple/wrangler.json --widget .openclientcheck-staging/qa20270101-simple/widget.json
npm run staging:build
npx wrangler deploy --dry-run -c .openclientcheck-staging/qa20270101-simple/wrangler.json
npx wrangler deploy -c .openclientcheck-staging/qa20270101-simple/wrangler.json --secrets-file .openclientcheck-staging/qa20270101-simple/secrets.json
```

Use the managed folder instead when testing managed mode. Never reuse signing
keys or widget credentials across installations. Keep the private stage secrets
for redeployments; the preparation script refuses to overwrite existing files.

## Low-volume smoke test

```sh
npm run staging:smoke -- https://openclientcheck-stg-qa20270101-simple.YOUR_WORKERS_SUBDOMAIN.workers.dev
```

The check accepts only dedicated staging workers.dev origins. It verifies public
JWKS, safe configuration, enforcement of missing proofs, wrong origins and an
invalid challenge. It does not generate load or test unrelated services. A new
Worker or updated assets can return transient 404s while deployment propagates;
wait briefly, retry the smoke command and investigate persistent errors.

Open the same origin's `/compat.html`. The actual Firebase SDK uses
OpenClientCheckProvider and sends the familiar `X-Firebase-AppCheck` header to a
strict staging verifier. Verify and call API, force refresh, reload, and in
managed mode exercise limited-use replay. A real Turnstile proof must be obtained
in the browser; mock proofs do not count as a successful cloud test. Only
outcomes are displayed, not token strings.

For Managed Admin testing, use the guided installation after the issuer is deployed:

```sh
npm run admin:setup -- --issuer-config .openclientcheck-staging/qa20270101-managed/wrangler.json --name openclientcheck-stg-qa20270101-admin
npm run admin:setup -- --issuer-config .openclientcheck-staging/qa20270101-managed/wrangler.json --name openclientcheck-stg-qa20270101-admin --apply
```

Confirm the same dedicated D1 binding. The new Admin denies all requests until
Access verifier settings are configured. In the Cloudflare dashboard, select
**only this Admin Worker** → Network security → Enable Access → All traffic.
Choose a restrictive allow policy for trusted administrators. Then run:

```sh
npm run admin:access -- --config wrangler.admin.openclientcheck-stg-qa20270101-admin.local.json
npm run admin:access -- --config wrangler.admin.openclientcheck-stg-qa20270101-admin.local.json --apply
```

Verify anonymous requests to the UI, API and assets are denied, an allowed
administrator can sign in, a staging policy change persists, and disabling the
app rejects fresh issuance. Restore the test policy after validation. Analytics
may remain unconfigured. Review the [admin deployment guide](admin.md).

As an alternative for an already-created Access application, generate the managed
plan with `--access-issuer https://TEAM.cloudflareaccess.com --access-aud AUDIENCE`
and use the resulting Admin configuration. Do not combine the two approaches.

## Local browser check

Run `npm run staging:build`, then `npm run staging:test:browser` (install Chromium
with Playwright first if needed). This exercises the staging assets in a real
browser with all requests intercepted, actual Worker/SDK code and mocked
Turnstile plus local SQLite. It is not a substitute for the live cloud test.

## Production readiness checklist

- Both independently deployed issuer modes pass real Turnstile and signed-token checks.
- Managed replay protection rejects a second use; disabling the app blocks fresh
  issuance. Verify the same public JWKS survives a regular staging redeployment.
- If signing-key rotation is in scope, separately test the selected signing mode
  with disposable resources using the [key rotation guide](keys.md). The regular
  Managed registry does not enable the optional managed signing ring.
- The Firebase migration fixture passes with real Turnstile; a separate test
  application can keep its existing header and getToken calls.
- Admin access, origin allowlists, rate limits, debug credentials and recovery
  are reviewed. Traffic tests must be bounded and authorized.
- Verify dependency licenses and review security advisories. Use no real customer or production data in staging.
- Verify privacy disclosures, retention, cleanup, and documentation before allowing real users.


## Updating an earlier local configuration

The repository layout changed before the first public release. The Worker names,
bindings, HTTP routes, npm package exports and numbered migration files are unchanged.
The root `wrangler.json` remains the managed install entry point. Review your
local changes before pulling; keep backups of existing configuration and private
keys. Do not provision a new database or re-enroll an app just to update paths.

For manual configurations under `deploy/`, use the updated templates and copy
your existing account, Worker, routes, variables and binding IDs into them. If
you kept a custom configuration in the repository root, its paths are relative
to that file instead.

For older generated **root Admin** configurations, update only the following
fields before running `admin:setup` or `admin:access` again:

- `main`: `apps/admin/worker.js`
- `assets.directory`: `./apps/admin/dist`
- `d1_databases[0].migrations_dir`: `deploy/migrations/registry`

For older generated **staging** configurations in
`.openclientcheck-staging/<label>-<mode>/`, update only the affected paths:

| Field | Issuer fixture | Optional Admin fixture |
| --- | --- | --- |
| `main` | `../../examples/staging/worker.js` | `../../apps/admin/worker.js` |
| `assets.directory` | `../../examples/staging/dist` | `../../apps/admin/dist` |
| `DB.migrations_dir` | `../../deploy/migrations/registry` | `../../deploy/migrations/registry` |

Leave unrelated fields and secrets untouched. Run a Wrangler dry run before
redeploying. Existing D1 migration tracking continues to use the original
migration filenames.
