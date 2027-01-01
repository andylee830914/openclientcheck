---
title: "Configuration reference"
description: "Configure the issuer, application policies, storage, and development-only debug grants."
slug: "reference/configuration"
---

## Deployment modes

| Feature                          | Single-app                  | Managed apps                                                     |
| -------------------------------- | --------------------------- | ---------------------------------------------------------------- |
| Issuer config                    | deploy/wrangler.simple.json | wrangler.json (button) or deploy/wrangler.apps.json (manual)     |
| App configuration                | Worker vars and Secrets     | Kumo and D1                                                      |
| Regular JWT verification         | Local                       | Local or current policy lookup                                   |
| Limited-use tokens, debug tokens | Unavailable                 | Requires DB                                                      |
| Managed signing keys             | Optional dedicated KEY_DB   | Included with Deploy to Cloudflare; optional for manual installs |

**Single-app mode.** Configure TOKEN_TTL_SECONDS (120–3600, default 1800),
AUTO_REFRESH (default false), RATE_PROFILE (low, standard, high, very_high or
maximum) and CHECK_MODE (enforce by default, or monitor). Admission ceilings
and all five profiles are configurable in the issuer Wrangler rate-limit
bindings. See [traffic and cost protection](../guides/deploy/traffic.md).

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

## Debug builds only

Enable debug on a development app and issue a one-hour secret in the console.
Pass debugToken to createClientCheck from a secure test harness. Never commit it,
log it or ship it in public builds. Only the digest is stored. Use
`verifier(issuer,appId,undefined,{debugOnly:true})` in a dedicated test
backend. Normal verifiers reject debug JWTs and vice versa.
Revocation or any app edit blocks new exchanges. Issued debug JWTs live
for at most two minutes. Remove expired rows periodically with
`DELETE FROM debug_tokens WHERE expires <= unixepoch()*1000`.

## Configuration boundaries

The issuer requires an exact HTTPS origin in production. Browser origins are not user authorization. Turnstile keys and signing material must be kept private except for the public site key and public JWKS. A valid JWT is not proof of application code integrity. Native mobile attestation, persistent anonymous sessions and native mobile SDKs are not currently included.


## Signing algorithms

The optional issuer variable `SIGNING_ALGORITHM` selects the initial
managed signing key (RS256 by default); it does not rotate an existing key.
The local setup and staging secret scripts also accept this environment
variable. Supported values are RS256, ML-DSA-44, ML-DSA-65, and ML-DSA-87.
Enable `webcrypto_modern_algorithms` in issuer and consuming Worker
configurations using ML-DSA. See [signing key rotation](../guides/deploy/keys.md)
for upgrades from unsupported keys and algorithm changes.
