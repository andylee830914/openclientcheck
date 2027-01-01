---
title: "Deploy to Cloudflare"
description: "Provision the public managed issuer and its dedicated D1 registry."
slug: "deploy/managed"
---

## Managed installation

Use the README's Deploy to Cloudflare button from the public source repository.
Cloudflare Workers Builds creates a new repository, Worker and dedicated D1
databases in your own accounts: one for apps and limited-use token receipts,
one for encrypted signing keys. The issuer generates its initial RS256 key (or a configured ML-DSA key)
automatically and supports managed rotation. No admin Worker or analytics is enabled.

1. Choose an unused Worker name and **two new, separate** D1 databases (DB
   and KEY_DB). Determine its exact HTTPS issuer URL, including your existing
   workers.dev subdomain. If using a custom domain, set it before first use (see below).
2. Create a new managed [Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile)
   restricted to the frontend hostnames (include the issuer hostname for the
   built-in demo). Do not enable pre-clearance or use test keys.
3. Generate a wrapping secret on a trusted device:

   ```sh
   openssl rand -hex 32
   ```

   Save the 64 hexadecimal characters in a trusted secret manager and back
   them up separately from the key database. Paste them into KEY_WRAP_SECRET.
   This encrypts the signing keys; it is not a signing key. Never change it on
   redeploy, commit it, or share it with the admin Worker.

4. On the Cloudflare setup page keep the root build directory and the default
   commands (`npm run build`, `npm run deploy`). Set the three ordinary
   variables in the Wrangler configuration and the three Worker Secrets
   listed in `.dev.vars.example`:

   | Configuration    | Value                                              |
   | ---------------- | -------------------------------------------------- |
   | ISSUER           | Exact HTTPS workers.dev origin (no trailing slash) |
   | APP_ID           | Initial app ID, e.g. demo-web                      |
   | ORIGINS          | Comma-separated exact HTTPS frontend origins       |
   | SITE_KEY         | Turnstile public site key                          |
   | TURNSTILE_SECRET | Secret of the same widget                          |
   | KEY_WRAP_SECRET  | 32 random bytes, encoded as 64 hex characters      |

   Include ISSUER in ORIGINS to try the same-origin playground.

5. Workers Builds applies native migrations to both provisioned databases and
   inserts the first app atomically, before deploying the issuer. Initial
   enrollment happens only once. Redeployments preserve existing app settings
   and never recreate deleted or disabled apps. The installer refuses to seed
   a nonempty database without its own installation marker.
6. If using a custom issuer domain, complete the domain configuration before
   requesting a token or opening the JWKS. At the first signing operation or
   JWKS request, the issuer creates exactly one encrypted ring; simultaneous
   requests converge on the same key. A missing or unreadable initialized ring
   fails closed, rather than silently generating a replacement. Verify the
   JWKS and playground with and without a token before allowing real users.
7. Follow the [Admin installation](admin.md) to manage apps and rotate keys.
   The Admin uses a private service binding and never receives KEY_DB or KEY_WRAP_SECRET.

## Manage additional apps

The first app uses the two Turnstile settings from the setup page. When adding
apps, configure the complete APP_CREDENTIALS JSON map in Worker Secrets
(including the original app); an explicit map supersedes the initial pair.
After enrollment, the D1 registry is authoritative for app origins, enablement,
policy and debug settings. Do not edit the initial app ID to enroll another app.

The optional Kumo admin Worker uses the same D1 database but remains separate
and protected by Cloudflare Access. Follow
[Admin installation](admin.md); it reuses the new DB
binding and leaves analytics disabled. The public issuer never serves the admin UI.

See [Cloudflare's deploy-button documentation](https://developers.cloudflare.com/workers/platform/deploy-buttons/).
The deploy button requires a publicly accessible source repository. For an
isolated deployment test, follow the [staging guide](staging.md).

## Use a custom issuer domain

The button defaults to a workers.dev origin. Choose the final issuer before
integrating SDKs and backend verifiers. To use an owned custom domain, configure
it in the same deployment repository's `wrangler.json`:

```json
{
  "workers_dev": false,
  "routes": [{ "pattern": "check.example.com", "custom_domain": true }],
  "vars": {
    "ISSUER": "https://check.example.com",
    "APP_ID": "demo-web",
    "ORIGINS": "https://app.example.com"
  }
}
```

Merge these fields into your existing config; keep the provisioned D1 UUID,
other bindings and the wrapping secret unchanged. Complete this change
before the initial ring is generated. The managed deploy script
requires the exact issuer hostname to match either the configured workers.dev
Worker or an explicit custom-domain route. It rejects mismatches before any
D1 write. A zone and permission to attach its custom domain are required.
Configure the route and update the deployed issuer together; changing
`ISSUER` alone is not a domain migration.

The first-app enrollment is idempotent, so changing ORIGINS in the deployment
config does not rewrite existing app settings. Update allowed frontend origins
in the Admin console and update the Turnstile widget hostnames. Once the managed
ring has been initialized, its encryption and identity are pinned to ISSUER.
Do not change ISSUER on that installation; use a separate installation and
planned verifier migration for a different origin. Do not enable Access on
the public issuer.

See [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
for zone permissions and route setup. If Workers Builds cannot apply native
migrations, ensure its existing deployment token can write the provisioned D1
database; do not grant Access API editing rights to the issuer pipeline.

## Upgrade an existing single-app issuer

The deploy button already provisions the registry. Without a DB binding the
original single-app setup still works. For a manual upgrade of an existing
single-app issuer:

1. Create a dedicated D1 database. Add the same top-level
   `"d1_databases":[{"binding":"DB","database_name":"openclientcheck","database_id":"YOUR_ID","migrations_dir":"migrations/registry"}]`
   to the manual issuer config under `deploy/` and `deploy/wrangler.admin.json`.
   The root button configuration uses `deploy/migrations/registry` instead.
   Run `npx wrangler d1 migrations apply DB --remote -c deploy/wrangler.admin.json`.
2. Deploy the Access-protected admin first. Only grant access to trusted
   operators. Register the existing APP_ID and origins before switching
   the issuer. Store a JSON string in the issuer's APP_CREDENTIALS secret,
   keyed by App ID, for example
   `{"viewer":{"siteKey":"PUBLIC","secret":"PRIVATE"}}`.
   Use a dedicated Turnstile widget per app. No provider secret goes to D1.
3. Deploy the issuer. DB becomes authoritative with no fallback to an
   unregistered app. APP_ID selects the default for older clients.
   Use /?appId=viewer for the demo or /config?appId=viewer and
   /protected?appId=viewer. The SDK adds appId to /exchange.
   API backends must pin the intended audience independently of client input.
   The dashboard can filter newly recorded events by app. Disabling an app stops new issuance,
   not offline verification of already issued tokens.
4. Optionally set `isTokenAutoRefreshEnabled: true` on `createClientCheck`
   to prefetch at initialization and renew around half the lifetime with jitter.
   Set it to false for on-demand verification, or omit it to follow the issuer's
   renewal policy after the first successful exchange. Call `stop()` on teardown.
   A failed background renewal may retry with bounded backoff while an existing token
   remains valid.

For the native migration and configuration details, see [configuration reference](../../reference/configuration.md).

## Isolate the playground

For a public managed issuer, create a distinct app for the optional playground,
with only the issuer origin and its own Turnstile widget. Add that app's
credentials to `APP_CREDENTIALS` together with the existing apps' credentials.
Set `PLAYGROUND_APP_ID` to its ID. The playground opens that app and its
sample protected endpoint rejects other application IDs. Client verification
APIs continue to use the explicitly requested app or the installed default.
Disable the playground in the Admin settings when it is not needed.
