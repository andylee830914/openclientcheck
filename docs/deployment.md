# Deployment and operations

## Local development

Use Node.js 24. Run `npm ci`, `npm run setup`, `npm test`, then `npm run dev`.
Open http://localhost:8787 exactly. Choose **Call without token** (401), then
**Verify & call API** (200). The demo uses Cloudflare's always-pass test keys
and still needs network access. Test mode relaxes action and hostname checks
only on the exact localhost issuer with the dummy secret. Never expose dev
to the Internet. Setup creates `deploy/.dev.vars` once and refuses to overwrite it.
If you already have a local `.dev.vars` from an earlier checkout, move it to
`deploy/.dev.vars` instead of generating a new signing key.

## Deploy to Cloudflare with the button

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

### Manage additional apps

The first app uses the two Turnstile settings from the setup page. When adding
apps, configure the complete APP_CREDENTIALS JSON map in Worker Secrets
(including the original app); an explicit map supersedes the initial pair.
After enrollment, the D1 registry is authoritative for app origins, enablement,
policy and debug settings. Do not edit the initial app ID to enroll another app.

The optional Kumo admin Worker uses the same D1 database but remains separate
and protected by Cloudflare Access. Follow
[Guided admin installation](#guided-admin-installation); it reuses the new DB
binding and leaves analytics disabled. The public issuer never serves the admin UI.

See [Cloudflare's deploy-button documentation](https://developers.cloudflare.com/workers/platform/deploy-buttons/).
The private source repository cannot provide a public deploy button; use the
[isolated staging guide](staging.md) until release review is complete.

## Preview rename

OpenClientCheck uses the new resource names and token identifiers from its first
deployment. The earlier unpublished preview was not deployed. For development,
use a fresh local test database and fresh temporary keys rather than reusing
pre-rename local state. Never modify an unrelated
database or rotate existing production application credentials.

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

## Deploy Simple without a database

1. Choose an unused Worker name in deploy/wrangler.simple.json (separate from the managed issuer). Determine its exact
   https://NAME.SUBDOMAIN.workers.dev origin or configure a custom domain.
2. Create a dedicated [Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile)
   for your application hostname(s). For a demo include the Worker hostname.
3. Run `npm run setup -- production` once. Edit secrets.json locally.
   Keep SIGNING_KEY unchanged. Set SITE_KEY and TURNSTILE_SECRET to the real pair,
   ISSUER to the Worker HTTPS origin without trailing slash, APP_ID to your app ID,
   ORIGINS to comma-separated exact frontend HTTPS origins without paths or trailing slashes.
   Include ISSUER in ORIGINS only if using the built-in demo. For production remove
   apps/issuer/public/index.html and allow only your real client origins.
4. Run `npx wrangler login`, `npm run deploy:simple -- --dry-run`, then `npm run deploy:simple`.
   The deploy script uploads secrets via Wrangler. Back up secrets.json securely,
   never publish it or .dev.vars. Reuse the same keys across deploys.
5. Test both buttons with a real browser on the configured demo origin before rollout.
   Check that a disallowed origin cannot exchange a challenge.

## Integrate a web app

Copy apps/issuer/public/sdk.js into your app. Load Turnstile before calling getToken.

```html
<div id="widget"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script>
<script type="module">
  import { createClientCheck } from "./sdk.js";
  const client = createClientCheck({
    issuer: "https://check.example.com",
    appId: "demo-web",
    siteKey: "YOUR_PUBLIC_SITE_KEY",
    container: "#widget",
  });
  const response = await fetch("/api/data", {
    headers: { "X-App-Check": await client.getToken() },
  });
</script>
```

One client per page. Concurrent calls share a promise. Tokens stay in memory
for approximately 29 minutes by default, then refresh on demand. getToken(true) forces a new check.
For cross-origin APIs allow X-App-Check in the API's CORS policy.

## Verify in Node.js or another Worker

Use the server SDK and initialize once per process or isolate. See [SDK integration](sdk.md). Existing source imports require the package source alongside their compatibility modules.
Pin the issuer and app ID in trusted server configuration.

```js
import { verifier } from "@openclientcheck/server";
const verify = verifier("https://check.example.com", "demo-web");
export async function protectedHandler(request) {
  try {
    const proof = await verify(request.headers.get("X-App-Check"));
    if (proof.origin !== "https://app.example.com")
      return new Response(null, { status: 403 });
  } catch {
    return new Response(null, { status: 401 });
  }
  return Response.json({ ok: true });
}
```

The verifier fetches /.well-known/jwks.json on first use and caches the keys.
POST /exchange validates the Turnstile response via Siteverify, hostname and
action=openclientcheck. The Worker signs an ES256 JWT with a default 1800-second lifetime.
GET /config exposes only the public site key and app ID.

## Security boundaries

- One active signing key per issuer. Skipping the rotation overlap can invalidate tokens
  and cause temporary failures while verifiers cache old keys.
- A successful challenge does not prove code integrity or identity. Origin is
  a browser control, not a credential. A copied bearer token can be replayed
  until expiry. Never log it. Use separate authentication and authorization.
- Verify admission capacity and [cost controls](cost-protection.md) before public exposure.
  Native rate limiting is approximate and location-local, not a global spending ceiling.
  Apply independent API rate limits.
- No native attestation, persistent sessions, cross-tab coordination or native SDKs.
  OpenClientCheck JWTs are not Firebase-issued tokens. Turnstile remains a hosted dependency.
- Tests mock Siteverify. Review and load-test before production use.

[Turnstile validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) ·
[Testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) ·
[Workers rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

## Optional security metrics

Read [PRIVACY.md](../PRIVACY.md) first. The default wrangler.json has no dataset.
To opt in, align the Worker name and other settings in deploy/wrangler.metrics.json
with your deployment. Run `npm run deploy -- --dry-run -c deploy/wrangler.metrics.json`
and then `npm run deploy -- -c deploy/wrangler.metrics.json`. Use one dedicated dataset
per app/environment. Adjust the table name in scripts/report.js if you rename the dataset.

For an API in a separate Worker in the same account use the server SDK.
Add the same analytics_engine_datasets and METRICS_ENABLED settings to that
Worker's config. Use a fixed route number (1–99) per handler. Reserve 1 for
the demo. Never derive these numbers from a URL or identity.

```js
import { apiCheck } from "@openclientcheck/server";
import { verifier } from "@openclientcheck/server";
const verify = verifier("https://check.example.com", "demo-web");
export default {
  async fetch(request, env) {
    const check = apiCheck(verify, env, {
      mode: "enforce",
      route: 2,
      origins: ["https://app.example.com"],
    });
    const decision = await check(request);
    if (!decision.allow) return new Response(null, { status: 401 });
    // Run authentication and resource authorization separately.
    return Response.json({ ok: true });
  },
};
```

Handle CORS preflights before checking. Monitor mode deliberately allows
unverified requests and returns null claims on failure. Use it only where
existing protection remains in place. The demo follows its configured regular verification mode.
Off Cloudflare, use the verifier independently or implement a synchronous
METRICS.writeDataPoint adapter for a trusted server-side collector.
No public collector or automatic remote upload is included.

Run `npm run report` on a trusted admin machine with CF_ACCOUNT_ID and
CF_ANALYTICS_TOKEN (Account Analytics Read, restricted to this account)
in the environment. Do not ship these credentials to the browser or Workers.
The SQL report estimates the last 24 hours with SUM(_sample_interval).
Issuer success counts issued tokens over exchange attempts, including
malformed and rate-limited requests. API success counts verified proofs over
checks, even in monitor mode. Neither measures unique people. Writes are
best effort. A missing dataset before the first write can cause query errors.

## Kumo admin console

Use Node 24 and run `npm ci`, then `npm run admin:demo`. The Vite development
server uses synthetic data and in-memory preferences. Keep it on localhost.
Use `npm run admin:build` to compile the production UI. The admin Worker
is independent from the public issuer and the CLI report still works.

### Guided admin installation

The public Deploy to Cloudflare flow installs the issuer only. Cloudflare
deploy buttons do not deploy multiple Workers together. Install the independent
Admin from the **deployment repository created by Cloudflare** (not the
unprovisioned upstream template), after the issuer has been deployed:

```sh
npm ci
npx wrangler login
npm run admin:setup
```

The plan reads the actual issuer's configured D1 binding and derives a distinct
Admin Worker name and workers.dev origin. It writes an ignored
`wrangler.admin.<admin-worker-name>.local.json` file, with no cloud writes.
Review the Worker name, origin and database; check that the name is unused in
your account. To deploy:

```sh
npm run admin:setup -- --apply
```

The command verifies the registry installation marker with a read-only D1
query, builds the UI and deploys the separate Worker. It never creates another
database or applies migrations. Until Access verifier settings are configured,
every request to the admin is denied, including static assets. No signing
key, Turnstile secret, key-management service or analytics token is copied.

Use `--issuer-config PATH` to target an explicitly selected managed
configuration (for example the isolated staging config), `--name NAME` for a
different unused Admin Worker name, and `--account-id ID` to pin the account
when it is not already specified. For an Admin custom domain, use the same
options during plan and application:

```sh
npm run admin:setup -- --domain check-admin.example.com
npm run admin:setup -- --domain check-admin.example.com --apply
```

If the public issuer itself uses a custom domain and you prefer a workers.dev
Admin, specify `--subdomain YOUR_ACCOUNT_SUBDOMAIN` instead. Preview URLs stay
disabled. Reject aliases and keep a separate Admin origin from the issuer and
the protected frontend application.

### Enable Access and obtain verifier settings

In the dashboard, select the **Admin Worker only** → Access → Worker Access,
enable protection for all traffic, and allow only trusted administrators.
Never enable account-wide Access for this installation or protect the public
issuer. If you use a custom domain, ensure it is attached and reachable.

Then copy the generated config filename printed by the setup command and run
(the example assumes the default installer Worker name):

```sh
npm run admin:access -- --config wrangler.admin.openclientcheck-admin.local.json
npm run admin:access -- --config wrangler.admin.openclientcheck-admin.local.json --apply
```

The first command only verifies the signed Cloudflare Access metadata returned
by the exact Admin origin. The second saves the verified team domain and
application AUD in the local config and deploys the Admin. No Access API token
or identity cookie is required. The procedure follows the signed metadata
discovery used by [cloudflared](https://github.com/cloudflare/cloudflared/blob/master/token/token.go):
requests do not follow redirects, and the metadata signature, issuer domain,
hostname, time and audience are checked before persisting anything.

If metadata is unavailable (for example propagation is still pending), retry
after enabling Access. Alternatively use the team domain and Application AUD
shown in Zero Trust:

```sh
npm run admin:access -- --config wrangler.admin.openclientcheck-admin.local.json \
  --access-issuer https://YOUR-TEAM.cloudflareaccess.com \
  --access-aud YOUR_APPLICATION_AUD --apply
```

A changed Access application requires deliberate `--replace` after reviewing
the new policy. Failed discovery never overwrites verifier settings. The
Worker continues validating Access JWTs before serving UI or APIs (Static
Assets do not expose `ctx.access` to the user Worker). Confirm an anonymous
request is denied and that only an allowed account can sign in. Refer to
[Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

The generated config remains local and installation-specific. Re-running
setup with the same binding preserves verified Access settings and synchronizes
the issuer traffic-profile display values on --apply. The issuer Wrangler
bindings remain authoritative; changing their numeric limits requires issuer
redeployment, not an Admin API token. The special
`--dry-run` option builds and checks the deployment locally without publishing
or applying a migration. Keep a secure backup of your deployment configuration.

### Deploy privately (manual configuration)

1. Create a Cloudflare Access self-hosted application covering the entire admin
   hostname, with an allow policy limited to administrators. Configure an
   admin-only custom domain in deploy/wrangler.admin.json, for example
   `"routes":[{"pattern":"admin.example.com","custom_domain":true}]`.
   Keep workers.dev and preview URLs disabled. Use a separate hostname from
   the public issuer and exclude this admin domain from the issuer allowlist.
2. Fill in ACCESS_ISSUER (https://TEAM.cloudflareaccess.com without trailing slash),
   ACCESS_AUD (the Access application's audience tag) and CF_ACCOUNT_ID.
   The Worker verifies Access JWTs before serving assets or APIs. Every admitted
   user can change preferences when the optional KV binding is present.
3. Run `npm run admin:deploy`. Only when opting into Analytics, set the dedicated
   account-scoped Analytics Read secret via
   `npx wrangler secret put CF_ANALYTICS_TOKEN -c deploy/wrangler.admin.json`.
   Never add this credential to Vite, the issuer or a tracked config.
   Use one openclientcheck_events dataset per installation. If renamed, change
   the static dataset in apps/admin/worker.js and scripts/report.js together.
4. Confirm anonymous access is denied and the permitted admin sees real data.
   The dashboard groups sampled results over 1 hour, 24 hours or 7 days.
   No demo fallback appears in production. Empty data may mean no events.
   Only the optional D1 registry controls app enrollment. Signing keys are offline-managed by default.

### Optional shared controls

No KV is required to view statistics. To enable editing, provision a dedicated
KV namespace and add the same top-level entry to deploy/wrangler.admin.json and
deploy/wrangler.metrics.json, replacing the ID.

```json
"kv_namespaces": [{"binding":"SETTINGS","id":"YOUR_NAMESPACE_ID"}]
```

Deploy the issuer with the metrics config and the admin separately. With
SETTINGS bound, an absent preference or read error disables collection.
An explicit save overrides static metrics flags. Workers KV is eventually
consistent. Allow time for changes to propagate. Reads add cost and latency
to the issuer's exchange, config and protected endpoints. For external
API Workers import `withSettings` from `@openclientcheck/server` and pass
`await withSettings(env)` instead of env into apiCheck on each request.
A METRICS binding is still needed to write. Switching off collection does
not delete existing events. Remove SETTINGS only after setting the static
flags to the desired values.

[Agent access proposal](agent-access.md) — design only, not part of the released API.

## Managed apps (optional)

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
   After the first getToken the SDK refreshes halfway through the lifetime.
   Call stop() on teardown. A failed background attempt retries on demand.

### Debug builds only

Enable debug on a development app and issue a one-hour secret in the console.
Pass debugToken to createClientCheck from a secure test harness. Never commit it,
log it or ship it in public builds. Only the digest is stored. Use
`verifier(issuer,appId,undefined,{debugOnly:true})` in a dedicated test
backend. Normal verifiers reject debug JWTs and vice versa.
Revocation or any app edit blocks new exchanges. Issued debug JWTs live
for at most two minutes. Remove expired rows periodically with
`DELETE FROM debug_tokens WHERE expires <= unixepoch()*1000`.

### Manual signing key rotation

One signing ring per issuer, shared across apps. Use the current private
secrets.json on a trusted machine and keep a secure backup. Do not edit keys
concurrently. Each command changes local files only. Deploy with the same
secrets file and config after EACH step. Verify the live JWKS each time.

1. `npm run keys -- stage` publishes a second public key on deploy.
   Keep .next-key private. Wait for deployment and verifier caches to refresh
   (at least the longest JWKS cache lifetime, including intermediaries).
2. `npm run keys -- activate` signs with the new key on deploy. The previous
   public key remains valid. Wait until all old tokens have expired, including
   clock skew and deployment overlap.
3. `npm run keys -- retire` clears EXTRA_PUBLIC_KEY and removes .next-key.
   Deploy and check that only the active key remains. Verify that any stale
   EXTRA_PUBLIC_KEY binding is removed if your deployment skips empty secrets.

## Attestation providers

The issuer selects the provider. Production defaults to Turnstile. Managed
apps select it per app in the console. In single-app mode use PROVIDER in
the issuer config. Debug is a separate development-only credential path.
The backend checks signed token type and provider. The pre-v0.4 type with
no provider claim is accepted only by the Turnstile verifier.

### Bring your own verification service

Deploy your own trusted Worker and bind it privately on the issuer:

```json
"services": [{"binding":"CUSTOM_PROVIDER","service":"my-attestation-service"}]
```

In single-app mode set PROVIDER to custom. In managed mode choose Custom
in the admin console. No Turnstile key pair is needed for this app.
A browser integrates a proof callback, while the backend pins the provider:

```js
// Browser
const client = createClientCheck({
  issuer,
  appId,
  provider: "custom",
  challenge: async () => obtainFreshProof(),
});
// Backend
const verify = verifier(issuer, appId, undefined, { provider: "custom" });
```

The issuer sends POST /verify through the binding with exactly
`{appId, origin, proof}`. The proof must be a nonempty string up to 2048
characters within the 4096-byte exchange request. The service must
independently authenticate the proof, enforce expiry and replay protections,
and validate its binding to the requested app and origin. Return HTTP 200
with `{success:true,appId,origin}` only after verification. Return HTTP 200
with `{success:false}` on invalid evidence. Service failures return a 503
to the client. Never trust a client-supplied success flag. There is no
fallback to another production provider.

The browser demo covers Turnstile only. Custom deployments must supply their
own proof service and browser adapter. The service receives no cookies or
debug secrets from OpenClientCheck. Review its data handling separately. Use a
new app ID for a migration that requires simultaneous support for different
proof types. The built-in /protected endpoint is a demonstration, not a
replacement for pinning your own backend's issuer, app ID and provider.

## Rotate signing keys from Kumo

Use **one** rotation method. Finish any CLI rotation and clear EXTRA_PUBLIC_KEY
before adopting managed mode. Never roll a live managed issuer back to a
static config. The UI sends an operation name and the last observed revision.
The signing Worker generates and encrypts keys and serves public JWKS.
The console sees public key IDs, phase and earliest next-action time.

### One-time setup

1. Start with deploy/wrangler.managed.json and deploy/wrangler.admin-managed.json.
   Carry over all existing names, custom domains, Access settings and optional
   DB, SETTINGS, METRICS and custom provider bindings. Match the KEY_ADMIN
   service name to the issuer Worker. Set KEY_OPERATORS to a comma-separated
   list of trusted email addresses verified by the Access identity provider.
   Maintain a restrictive Access policy. The signed Access email and this list
   are both required. Only trusted infrastructure operators may bind KeyAdmin.
2. Create a **separate** D1 database and set its UUID in KEY_DB on the
   issuer only. Do not bind it to the admin Worker. Apply the separate schema
   with `npx wrangler d1 migrations apply KEY_DB --remote -c deploy/wrangler.managed.json`.
   No app registry DB is required for key management.
3. Generate a unique wrapping secret (32 cryptographically random bytes as 64
   hex characters) in a trusted secret manager. Back it up separately and set
   KEY_WRAP_SECRET only on the issuer using Workers Secrets. Never put it in
   the repository, Vite, frontend, admin Worker or D1. Losing or replacing
   this secret makes the stored ring unreadable. Protect D1 backups as well.
4. Deploy managed.js in prepare mode with the original ISSUER and current
   secrets. For a fresh installation omit SIGNING_KEY so the issuer creates
   the first key itself. Fresh installations cannot sign until step 6.
   For an existing issuer the original static key stays active during prepare.
5. Build the admin with `npm run admin:build`, deploy using
   `npx wrangler deploy -c deploy/wrangler.admin-managed.json`. Under **Keys**, choose **Initialize keys** once. Verify that the displayed kid matches the current JWKS
   when migrating. Stop on mismatch. Do not change the issuer URL.
6. Set KEY_MODE to managed in deploy/wrangler.managed.json and deploy the issuer
   with `npx wrangler deploy -c deploy/wrangler.managed.json`. Verify service health,
   public JWKS and a token exchange. Remove the legacy SIGNING_KEY secret and
   stop re-uploading secrets.json. Keep using these managed configs for future
   deploys. Managed mode never falls back to a local signing key on read errors.

### Subsequent rotations

- **Stage new key** generates a new private key inside the issuer and publishes both
  public keys. Wait **at least 15 minutes** and longer if any verifier or
  intermediary caches keys longer. Check JWKS propagation.
- **Activate new key** switches signing and retains only the old public key in the current
  ring. Wait **at least 65 minutes** before removing it. This covers the
  maximum one-hour JWT lifetime plus five minutes of margin.
- **Retire old public key** removes the retired key from the live JWKS. Previously cached
  copies can remain until refreshed. These are operator-confirmed steps,
  not automatic scheduling or emergency revocation.

Each write compares the prior revision. The server enforces both waits.
The local demo uses fake key IDs and skips the timers. The live issuer
reads the ring from D1 on signing, protected demo and JWKS requests.
Plan for D1 availability and cost. External API verifiers retain local JWKS
caching. Protect and test recovery of the wrapping secret and database together.

## Choose a deployment mode

| Feature                          | Single-app                | Managed apps                                          |
| -------------------------------- | ------------------------- | ----------------------------------------------------- |
| Issuer config                    | deploy/wrangler.simple.json      | wrangler.json (button) or deploy/wrangler.apps.json (manual) |
| App configuration                | Worker vars and Secrets   | Kumo and D1                                           |
| Regular JWT verification         | Local                     | Local or current policy lookup                        |
| Limited-use tokens, debug tokens | Unavailable               | Requires DB                                           |
| Managed signing keys             | Optional dedicated KEY_DB | Optional dedicated KEY_DB                             |

**Single-app mode.** Configure TOKEN_TTL_SECONDS (120–3600, default 1800),
AUTO_REFRESH (default false), RATE_PROFILE (low, standard, high, very_high or
maximum) and CHECK_MODE (enforce by default, or monitor). Admission ceilings
and all five profiles are configurable in the issuer Wrangler rate-limit
bindings. See [cost protection](cost-protection.md).

**Managed apps and upgrades.** Bind the same DB in the issuer and admin
configs, replace example UUIDs, back up the database, and run:

```sh
npx wrangler d1 migrations apply DB --remote -c deploy/wrangler.apps.json
```

Only pending migrations are applied. Existing apps retain their configured TTL
and mode. Legacy 10/30/60 policies map to Low/Standard/High. New managed apps
default to 1800 seconds and Standard. Register apps
and configure APP_CREDENTIALS before deploying with
`npm run deploy -- -c deploy/wrangler.apps.json`. Retain the ten-minute cleanup
schedule. If managed signing is already enabled, merge DB, rate limits
and triggers into the existing managed configuration and preserve KEY_DB,
KEY_MODE, service bindings and secrets. Never switch back to static keys.
Analytics Engine is disabled by default; the SETTINGS KV flag takes
precedence when bound.

Update all verifiers and rotation services before allowing TTL above
600 seconds. Finish any in-progress key rotation first. TTL and refresh
changes take effect at the next issuance. A client refresh option
overrides the issuer policy. Older metrics without an app label appear
only in the unfiltered view.

### Protect a high-cost operation

Use the new SDK and a fixed purpose. Each invocation asks for a fresh proof.
Do not send a limited-use token to the normal verifier.

```js
// Browser using the client from the integration example
const token = await client.getLimitedUseToken("notebook.generate");
await fetch("/api/notebook", {
  method: "POST",
  headers: { "X-App-Check": token },
});
```

Use the server SDK in the trusted API Worker. Bind the same DB to all consumers. For
analytics, also configure matching METRICS and settings bindings. Construct
the guard once for the pinned route and environment. Run it after independent
user authorization and before the costly side effect.

```js
import { appGuard } from "@openclientcheck/server";

const check = appGuard(env, {
  issuer: "https://check.example.com",
  appId: "viewer",
  provider: "turnstile",
  route: 3,
  action: "notebook.generate",
});
const decision = await check(request);
if (!decision.allow) return new Response(null, { status: 403 });
```

Omit action for ordinary requests. The guard reads current policies from DB
or local Worker vars. Plain verifier() checks signatures and signed claims
offline and cannot observe mode or immediate disablement. Never choose the
expected app, provider or action from request input. Monitor mode permits
failed regular checks without claims. Limited-use checks in appGuard always
enforce validation and atomic consumption. Missing storage fails closed.
The issuer cannot authorize a user to perform an action. Enforce permissions
and application idempotency separately. A consumed token cannot be retried,
even if a later operation fails. Reacquire one for an authorized retry.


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
