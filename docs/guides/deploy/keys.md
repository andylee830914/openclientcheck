---
title: "Signing key rotation"
description: "Choose RS256 or post-quantum ML-DSA signing and rotate keys safely."
slug: "deploy/keys"
---

## Signing algorithms

New issuers use **RS256** (RSA-2048 and SHA-256) by default. The three
RFC 9964 post-quantum algorithms, **ML-DSA-44**, **ML-DSA-65**, and
**ML-DSA-87**, are optional. The signing key determines the JWT algorithm;
the issuer never selects it from a request. A single key ring is shared by
all apps on that issuer.

Cloudflare Workers require the `webcrypto_modern_algorithms` compatibility flag
for ML-DSA; issuer templates include it. Set the same flag on consuming Workers.
Other backends need a compatible JOSE library and runtime. Verify support and
header size limits before changing algorithms: ML-DSA signatures are larger
than RSA signatures. RSA is a transition choice, not post-quantum protection.
Use a trusted verifier policy such as `algorithms: ["ML-DSA-44"]` when only
post-quantum tokens are allowed. During a normal algorithm rotation, allow
both old and new supported algorithms explicitly until the old key is retired.

### Choosing an ML-DSA parameter set

All three options follow [NIST FIPS 204](https://csrc.nist.gov/pubs/fips/204/final) and [RFC 9964](https://www.rfc-editor.org/rfc/rfc9964.html). Signature sizes below are raw bytes, before JWT base64url encoding.

| Algorithm | NIST security category | Signature size | Suggested use |
| --- | ---: | ---: | --- |
| ML-DSA-44 | 2 | 2,420 B | Minimize JWT size for frequently called APIs |
| ML-DSA-65 | 3 | 3,309 B | Balanced post-quantum choice; NIST recommends this parameter set by default |
| ML-DSA-87 | 5 | 4,627 B | Higher security margin when larger tokens are acceptable |

RS256 remains the default for interoperability. ML-DSA protects token signature authenticity against known quantum attacks; it does not make the entire application quantum-resistant. In particular, Turnstile, TLS and other infrastructure have separate security properties. Short-lived tokens reduce exposure but do not protect a quantum-vulnerable signing key from future forgery. Switching algorithms is optional; benchmark real workloads and check proxy header limits first.

Set `SIGNING_ALGORITHM` to a supported value when generating the initial key
using the setup script or fresh managed installation. Existing keys are not
changed by that setting. For later changes, use the key rotation sequence.

## Upgrade from unsupported signing keys

OpenClientCheck no longer issues or accepts ES256 (P-256). This is a breaking
change for preview deployments. Upgrade consumers and the issuer together;
expect previous tokens to become invalid. The legacy keys are never published
or used for signing by the new issuer. Keep the existing database and wrapping
secret backed up.

For a managed issuer, deploy the updated issuer and Admin, then open **Keys**.
An incompatible ring shows **Replacement required**. Select the new signing
algorithm and confirm **Replace unsupported key**. This operation requires the
same authorized key operator and current revision as normal rotation; it
atomically replaces the incompatible ring without deleting the database,
app settings, or analytics. It is not available with a supported active ring.
Verify the new JWKS before using the issuer. This deliberately does not provide
an overlap for unsupported tokens.

For static deployments, securely back up the existing `secrets.json` and
any unfinished rotation key. From the deployment checkout, run
`npm run keys -- replace RS256` (or choose a supported ML-DSA algorithm).
This replaces the signing key in the local secrets file, retaining other
configuration. Deploy the updated code with the updated secrets and remove
any stale EXTRA_PUBLIC_KEY secret. Previously issued tokens cannot be verified.
Do not delete an initialized managed key database.

## Manual rotation

One signing ring per issuer, shared across apps. Use the current private
secrets.json on a trusted machine and keep a secure backup. Do not edit keys
concurrently. Each command changes local files only. Deploy with the same
secrets file and config after EACH step. Verify the live JWKS each time.

1. `npm run keys -- stage` publishes a second public key on deploy. Supply
   a supported algorithm, e.g. `npm run keys -- stage ML-DSA-44`, to change
   algorithms; otherwise the current signing algorithm is retained.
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

- **Prepare new key** generates a new private key inside the issuer using the
  selected algorithm and publishes both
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
