---
title: "Deploy to Cloudflare"
description: "Provision the public managed issuer and its dedicated D1 registry."
slug: "deploy/managed"
---

## Managed installation

Use the README's Deploy to Cloudflare button from the public source repository.
Cloudflare Workers Builds creates a new repository, Worker and dedicated D1
database in your own accounts. The default installation supports managed apps
and limited-use token receipts. No admin Worker or analytics is enabled.

1. Choose an unused Worker name and a **new** D1 database. Determine its exact
   HTTPS issuer URL, including your existing workers.dev subdomain.
2. Create a new managed [Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile)
   restricted to the frontend hostnames (include the issuer hostname for the
   built-in demo). Do not enable pre-clearance or use test keys.
3. Generate a private ES256 signing key once on your trusted device. Node.js
   alone is enough; no checkout is needed. In a private directory, run:

   ```sh
   node -e 'const {generateKeyPairSync}=require("node:crypto"); const {writeFileSync}=require("node:fs"); const {privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"}); writeFileSync("openclientcheck-signing-key.json",JSON.stringify(privateKey.export({format:"jwk"})),{mode:0o600,flag:"wx"})'
   ```

   Keep the file private and back up the key. Copy its JSON into the
   SIGNING_KEY secret field in step 4. Do not generate a fresh key on redeploy.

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
   | SIGNING_KEY      | Private signing JWK JSON                           |

   Include ISSUER in ORIGINS to try the same-origin playground.

5. Workers Builds applies native migrations (including traffic profiles) to the provisioned DB binding and
   inserts the first app atomically, before deploying the issuer. Initial
   enrollment happens only once. Redeployments preserve existing app settings
   and never recreate deleted or disabled apps. The installer refuses to seed
   a nonempty database without its own installation marker.
6. Open the issuer URL and try the playground with and without a token. Verify
   the JWKS and rejection of unlisted origins before allowing real users.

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
The private source repository cannot provide a public deploy button; use the
[isolated staging guide](staging.md) until release review is complete.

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
other bindings and the signing key unchanged. The managed deploy script
requires the exact issuer hostname to match either the configured workers.dev
Worker or an explicit custom-domain route. It rejects mismatches before any
D1 write. A zone and permission to attach its custom domain are required.
Configure the route and update the deployed issuer together; changing
`ISSUER` alone is not a domain migration.

The first-app enrollment is idempotent. After installation, update allowed
frontend origins in the Admin console (including the new issuer origin only
if you want the demo), and update the widget's allowed hostnames. Existing
tokens and verifiers are pinned to the old issuer URL; update integrations
before retiring the old endpoint. Do not rotate the signing key just to
change domain. Do not enable Access on the public issuer.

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
4. Optionally set isTokenAutoRefreshEnabled to true on createClientCheck.
   After the first successful getToken the SDK refreshes around half the lifetime with jitter.
   Call stop() on teardown. A failed background attempt may retry with bounded backoff while an existing token remains valid.

For the native migration and configuration details, see [configuration reference](../../reference/configuration.md).
