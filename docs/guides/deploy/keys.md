---
title: "Signing key rotation"
description: "Rotate keys while preserving token verification during the transition."
slug: "deploy/keys"
---

## Manual rotation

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

## Rotate signing keys in the admin console

Use **one** rotation method. Finish any CLI rotation and clear EXTRA_PUBLIC_KEY
before adopting managed mode. Never roll a live managed issuer back to a
static config. The UI sends an operation name and the last observed revision.
The signing Worker generates and encrypts keys and serves public JWKS.
The console sees public key IDs, phase and earliest next-action time.

### Fresh Deploy to Cloudflare installations

The default installer provisions KEY_DB and initializes the encrypted signing
ring on first use. No SIGNING_KEY is required. Use the JWKS to confirm the
initial key ID, then install the separate Admin with `--key-operators`.
The Keys page is ready to prepare the next key. Keep the original wrapping
secret and KEY_DB together; a missing initialized ring or incorrect wrapping
secret fails closed. Do not change ISSUER after initialization.

### Manual adoption and existing installations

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
   No app registry DB is required for manual key management.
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

- **Prepare new key** generates a new private key inside the issuer and publishes both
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
