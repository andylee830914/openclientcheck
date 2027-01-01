---
title: "Server verification"
description: "Pin and validate the issuer, application and origin in your API."
slug: "sdk/server"
---

Install [`@openclientcheck/server`](https://www.npmjs.com/package/@openclientcheck/server) in your API project.

```sh
npm install @openclientcheck/server
```

Create one verifier instance per protected application and reuse it across requests.

```js
import { createRequestVerifier } from "@openclientcheck/server";

const verify = createRequestVerifier({
  issuer: "https://check.example.com",
  appId: "viewer",
  origins: ["https://app.example.com"],
});

export async function handler(request) {
  try {
    const claims = await verify(request);
    // Apply your own permission checks and resource budgets here.
    return Response.json({ ok: true, app: claims.aud });
  } catch {
    return new Response(null, { status: 401 });
  }
}
```

The verifier pins the token issuer, audience and exact origins and checks signature and lifetime. It caches the issuer's public JWKS. Never select trusted configuration from request input.

Handle CORS preflight separately. The browser's API request must be allowed to send `X-App-Check`. If you use a different header, set `headerName` explicitly on both sides. Reject tokens issued for another app or purpose.

## Choose an API protection mode

The Admin **API protection mode** setting is intended for integrations that use
managed app policies, such as `appGuard`. With `apiCheck`, configure the mode
explicitly on the API. Enforce rejects requests that fail verification; Monitor
allows regular requests to continue but does not return trusted claims on
failure. Enable analytics to measure results while evaluating Monitor mode.
A token-only verifier always checks tokens according to its own server
configuration and does not automatically read the Admin mode. Limited-use tokens
always require verification, regardless of the regular request mode.

Use Enforce in production once clients are ready.

## Protect sensitive operations

Use [limited-use proofs](limited-use.md) for replay-sensitive actions, and enforce normal user permissions or authorization independently. A reusable token is not proof of a unique user or authorization to modify resources.

## Hono middleware

The [`@openclientcheck/hono`](https://www.npmjs.com/package/@openclientcheck/hono) adapter supports Hono 4.13.28 and later 4.x releases. It includes the matching server SDK.

```sh
npm install @openclientcheck/hono hono@^4.13.28
```

```ts
import { Hono } from "hono";
import {
  openClientCheck,
  type OpenClientCheckVariables,
} from "@openclientcheck/hono";
const app = new Hono<{ Variables: OpenClientCheckVariables }>();
app.use(
  "/api/*",
  openClientCheck({
    issuer: "https://check.example.com",
    appId: "viewer",
    origins: ["https://app.example.com"],
  }),
);
app.get("/api/data", (c) =>
  c.json({ ok: true, app: c.get("openclientcheck").aud }),
);
```

Handle CORS preflight before the guard. Middleware fails closed and attaches
verified claims only; it does not authenticate people or authorize resources.
For managed policies, monitor mode and optional Analytics Engine integrations,
use `appGuard` or `apiCheck` from the server package.

Use `verifier` directly for token-only consumers that enforce their own origin
policy. Pin issuer, app ID, provider and limited-use action on the server; never
take them from untrusted request input.

For a migration from an API expecting a different credential header, specify the trusted `headerName: "X-Firebase-AppCheck"` option on `createRequestVerifier`, `openClientCheck`, `apiCheck` or `appGuard`. The default remains `X-App-Check`; do not accept both implicitly or weaken token validation. Configure the corresponding header in your API's CORS policy.


For optional monitoring and current registry policy checks, see [security metrics](../deploy/metrics.md). The token-only verifier does not query current policy or immediately observe app disablement.


## Signing algorithm policy

The verifier accepts RS256 and ML-DSA-44/65/87 by default; ES256 is not supported.
Set a trusted `algorithms` list on `createRequestVerifier`, `appGuard`, the
Hono middleware, or the low-level `verifier` options to require specific
algorithms (for example, `["ML-DSA-44"]`). Never take that policy from a request
or accept a different issuer's JWKS. A normal signing algorithm rotation
requires consumers to accept both supported algorithms during overlap.
Cloudflare consuming Workers need the `webcrypto_modern_algorithms` flag for
ML-DSA. Other runtimes must support RFC 9964; oversized HTTP headers should
be checked end to end before choosing the larger signatures.
