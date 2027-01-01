---
title: "Issuer HTTP API"
description: "Inspect the public endpoints and understand response and error handling."
slug: "reference/api"
---

Use the SDK for ordinary browser integration. The following interface describes the issuer protocol for diagnostic and custom integrations.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/.well-known/jwks.json` | Public signing keys for RS256 or ML-DSA verification |
| GET | `/config?appId=viewer` | Public app configuration |
| POST | `/exchange?appId=viewer` | Exchange a fresh attestation for a JWT |
| GET | `/protected?appId=viewer` | Built-in demonstration API |

The issuer accepts an exact HTTPS origin. The exchange requires a permitted browser `Origin` and JSON request body. `appId` in the body must match the selected app. Limited-use exchanges require a managed registry and an action.

```json
{
  "appId": "viewer",
  "response": "FRESH_PROVIDER_PROOF"
}
```

A successful exchange returns:

```json
{
  "token": "SIGNED_JWT",
  "expiresIn": 1800,
  "autoRefresh": false
}
```

The returned token is opaque to application code. Do not publish, log or put proofs in URLs. Use the trusted verification SDK, not unverified decoded claims.

The built-in `/protected` demo reports `signature.algorithm` and `signature.tokenBytes` only after an actual token passes verification. The values describe the verified token, including during key rotation, without returning the token or its signature bytes. The playground is a diagnostic, not a substitute for verifying requests on your own backend.

## HTTP errors

| Status | Meaning | Client action |
| --- | --- | --- |
| 400 | Malformed exchange or invalid action | Correct the request |
| 401 | Missing or invalid proof on protected API | Obtain a valid proof |
| 403 | App, origin or verification rejected | Check provider and configuration |
| 405 | Unsupported method | Check the endpoint |
| 413 | Exchange body too large | Limit the request body |
| 429 | Rate limit reached | Honor Retry-After and SDK cooldown |
| 503 | Configuration or provider unavailable | Retry with backoff; do not bypass verification |

The SDK coalesces concurrent regular requests, caches reusable tokens and respects cooldown. Use [limited-use tokens](../guides/sdk/limited-use.md) rather than a regular exchange for action-bound replay protection.
