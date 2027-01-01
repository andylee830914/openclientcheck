---
title: "Admin console"
description: "Install a separate, Access-protected administration Worker."
slug: "deploy/admin"
---

## Use the admin console

The console has four sections:

| Section | What you can do |
| --- | --- |
| Analytics | Review request counts, success rates, and common verification failures. |
| Applications | Register apps, manage allowed website origins, configure verification, and select a traffic profile. |
| Keys | Prepare, activate, and retire signing keys. |
| Settings | Turn analytics, website labels, and the public API playground on or off. |

### Register an app

Set up an app's verification credentials on the issuer first. For Turnstile,
use a dedicated widget and follow [Manage additional apps](managed.md#manage-additional-apps).
Open **Applications**, enter a unique **App ID**, then add **Allowed website
origins**. Press Enter to add each website or paste comma- or newline-separated
origins together. Remove a website with its tag's remove button. Use exact
origins such as `https://app.example.com` (including a non-default port if
needed), without paths or trailing slashes. HTTP is accepted only for local
development on localhost or 127.0.0.1.

- **Verification provider:** choose Turnstile or your configured custom provider.
- **Token lifetime:** how long reusable verification tokens remain valid.
  **Refresh tokens automatically by default** enables renewal around halfway
  through that lifetime after the first token exchange. An explicit SDK
  auto-refresh option overrides this policy; setting it to true also starts
  verification at initialization.
- **Traffic profile:** choose one of the built-in levels from Low to Maximum.
  See [Traffic and cost protection](traffic.md) for the per-minute limits.
- **API protection mode:** Enforce rejects failed checks. Monitor checks without
  blocking regular requests that fail verification. Use Monitor only while
  testing an integration that already has its own protection. Limited-use tokens
  still require verification. Your backend must use a compatible guard to honor
  the app's managed policy; a standalone verifier does not change its behavior
  when this setting changes.
- **Enable app:** disabling an app stops new tokens from being issued, not the
  offline verification of previously issued tokens.
- **Allow debug tokens:** use only for controlled development and testing.
  Saving changes revokes the app's existing debug tokens.

### Analytics and settings

Analytics estimates verification attempts, not unique visitors. **Collect
verification events** enables reporting for services sharing the settings
storage. **Record website labels** optionally records a numbered label for
successful verifications instead of the website address. Cloudflare retains
these analytics records for three months; switching off collection does not
delete past records. The **Enable playground** switch controls the optional
public test page and test endpoint without disabling your apps.

Review [verification analytics](metrics.md) and [privacy](../../reference/privacy.md)
before enabling collection. For the managed signing workflow, see
[signing key rotation](keys.md).

## Guided installation

The public Deploy to Cloudflare flow installs the issuer only. Cloudflare
deploy buttons do not deploy multiple Workers together. Install the independent
Admin from the **deployment repository created by Cloudflare** (not the
unprovisioned upstream template), after the issuer has been deployed:

```sh
npm ci
npx wrangler login
npm run admin:setup -- --key-operators you@example.com
```

The plan reads the actual issuer's configured D1 binding and derives a distinct
Admin Worker name and workers.dev origin. It writes an ignored
`wrangler.admin.<admin-worker-name>.local.json` file, with no cloud writes.
Review the Worker name, origin and database; check that the name is unused in
your account. To deploy:

```sh
npm run admin:setup -- --key-operators you@example.com --apply
```

The command verifies the registry installation marker with a read-only D1
query, builds the UI and deploys the separate Worker. It never creates another
database or applies migrations. Until Access verifier settings are configured,
every request to the admin is denied, including static assets. No signing
key, wrapping secret, Turnstile secret, key database or analytics token is copied.
For a fresh managed installer, the plan adds a private KEY_ADMIN service binding
to the issuer. The optional --key-operators list restricts key rotation to
matching Access-authenticated email addresses. Omitting it disables key operations.

Use `--issuer-config PATH` to target an explicitly selected managed
configuration (for example the isolated staging config), `--name NAME` for a
different unused Admin Worker name, and `--account-id ID` to pin the account
when it is not already specified. For an Admin custom domain, use the same
options during plan and application:

```sh
npm run admin:setup -- --domain check-admin.example.com --key-operators you@example.com
npm run admin:setup -- --domain check-admin.example.com --key-operators you@example.com --apply
```

If the public issuer itself uses a custom domain and you prefer a workers.dev
Admin, specify `--subdomain YOUR_ACCOUNT_SUBDOMAIN` instead. Preview URLs stay
disabled. Reject aliases and keep a separate Admin origin from the issuer and
the protected frontend application.

## Enable Access and obtain verifier settings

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

For rotation and adoption of older static installations, see [key rotation](keys.md).

## Manual installation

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

For optional Analytics Engine and shared KV controls, see [security metrics](metrics.md).
