# Isolated Cloudflare staging

Use a dedicated staging installation before changing a live application's attestation
provider. This fixture is not part of the production Worker assets. It contains no
production Firebase project configuration, users, captions or secrets.

## Resources

Use an account you control with an existing workers.dev subdomain. Authenticate
Wrangler securely; do not paste passwords or API tokens into chat or commit them.
Use a unique label for each test installation (for example, `qa20270101`).

- `openclientcheck-stg-<label>-simple`: independent Worker, no D1.
- `openclientcheck-stg-<label>-managed`: separate Worker and dedicated D1
  `openclientcheck-stg-<label>-db`.
- One dedicated Turnstile widget per Worker, restricted to that exact staging hostname.
- Optional separately named admin Worker, protected by Cloudflare Access before deployment.

No existing domains, routes, widgets, signing keys, databases or Worker settings
should be modified. For a previously generated local stage configuration, see
[updating its paths](deployment.md#updating-an-earlier-local-configuration). Do not use production resource IDs. Generated configuration and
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
invalid challenge. It does not generate load or test unrelated services.

Open the same origin's `/compat.html`. The actual Firebase SDK uses
OpenClientCheckProvider and sends the familiar `X-Firebase-AppCheck` header to a
strict staging verifier. Verify and call API, force refresh, reload, and in
managed mode exercise limited-use replay. A real Turnstile proof must be obtained
in the browser; mock proofs do not count as a successful cloud test. Only
outcomes are displayed, not token strings.

For managed admin testing, first configure a Cloudflare Access application for
`https://openclientcheck-stg-<label>-admin.<subdomain>.workers.dev` with a restrictive
allow policy. Include its exact issuer and audience when generating the managed
plan using `--access-issuer https://TEAM.cloudflareaccess.com --access-aud AUDIENCE`.
This writes a separately named admin config with the same dedicated DB. Verify
Access on every path before deployment; unauthenticated requests must be denied.
Analytics may remain unconfigured, and the console will show that status rather
than an error. Use a separate dataset and a minimally scoped token if enabled.
Review the [private admin deployment guide](deployment.md#deploy-privately).

## Local browser check

Run `npm run staging:build`, then `npm run staging:test:browser` (install Chromium
with Playwright first if needed). This exercises the staging assets in a real
browser with all requests intercepted, actual Worker/SDK code and mocked
Turnstile plus local SQLite. It is not a substitute for the live cloud test.

## Public release gates

- Both independently deployed issuer modes pass real Turnstile and signed-token checks.
- Managed replay protection rejects a second use; disabled-app and key-rotation
  behavior are verified using only staging resources.
- The Firebase migration fixture passes with real Turnstile; a separate test
  application can keep its existing header and getToken calls.
- Admin access, origin allowlists, rate limits, debug credentials and recovery
  are reviewed. Traffic tests must be bounded and authorized.
- Review the complete Git history for credentials/private content, verify dependency
  licenses and audit vulnerabilities; no real customer or production data is used.
- Verify privacy disclosures, retention, cleanup, and documentation. Keep source
  private and npm packages unpublished until the release review is complete.
