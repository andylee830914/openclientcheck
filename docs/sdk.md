# SDK integration

The npm workspace packages are an unpublished developer preview. No registry
scope is reserved or assumed. Run `npm ci`; inspect tarballs with
`npm run pack:check` or create local tarballs using `npm pack --workspaces`.
Install dependent package tarballs together when testing in another project.

## Standalone web SDK

`createAppCheck({ issuer, appId, siteKey?, container?, provider?, challenge?, debugToken?, isTokenAutoRefreshEnabled? })`
returns a client with `getToken(force?)`, `getLimitedUseToken(action)`, and
`stop()`.

With only an issuer and app ID, the SDK reads public configuration and lazily
loads Turnstile when a challenge is needed. Specify a container selector or
element to choose where the challenge appears; otherwise a temporary visible
container is created. Custom providers require `provider: "custom"` and a
fresh `challenge` callback. Proofs and tokens are never put in URLs.

Concurrent regular calls share one exchange. The regular token is cached in
memory; force refresh bypasses that cache. Auto-refresh is opt-in or inherits
issuer policy. Call `stop()` on teardown.

## Firebase compatibility

`EdgeCheckProvider` uses Firebase's official `CustomProvider`. EdgeCheck
exchanges an attestation for its own JWT and returns the expiration timestamp.
The official SDK owns reusable token caching, refresh and token-change listeners.
Firebase JS SDK 13.5.0 is used in compatibility tests. This is an experimental
integration, not an officially supported Firebase token format.

Use a dedicated, stable Firebase app name scoped to the EdgeCheck issuer and
app ID. Do not reuse an existing Firebase app instance or cache that previously
held Firebase-issued tokens, or share the name between different issuers/apps.
Do not initialize Firebase products on this dedicated app. Their servers do
not accept EdgeCheck JWTs. Keep the original Firebase app/provider for those
services.

Do not enable Firebase's global App Check debug mode for the EdgeCheck app.
For authorized EdgeCheck development, pass an EdgeCheck debug secret via
`debugToken` and use a separate debug verifier. Never ship debug credentials.

The Firebase SDK may persist reusable tokens in IndexedDB, unlike the standalone
memory-only SDK. Review storage rules and your privacy notice before opting in
to persistent SDK use or automatic refresh.

References: [Firebase web custom provider](https://firebase.google.com/docs/app-check/web/custom-provider),
[App Check JS API](https://firebase.google.com/docs/reference/js/app-check).

## Limited-use tokens

D1-managed mode issues 60-second, action-bound tokens. A fresh proof is required
for each exchange. Ordinary tokens are rejected by limited-use verifiers, and
a spent token cannot be used again.

```js
// Standalone SDK
const token = await client.getLimitedUseToken("notebook.generate");

// Firebase adapter (not firebase/app-check's getLimitedUseToken)
import { getEdgeCheckLimitedUseToken } from "@edgecheck/firebase";
const { token: limitedToken } = await getEdgeCheckLimitedUseToken(provider, "notebook.generate");
```

Firebase's limited-use API does not pass an EdgeCheck action to CustomProvider;
do not use it for EdgeCheck replay protection. The explicit helper requests a
fresh, action-bound token outside Firebase's ordinary cache.

On the server, construct a verifier with trusted, fixed options:

```js
import { createRequestVerifier } from "@edgecheck/server";
const verify = createRequestVerifier({
  issuer: "https://check.example.com",
  appId: "viewer",
  origins: ["https://app.example.com"],
  limited: { db: env.DB, action: "notebook.generate" }
});
const claims = await verify(request);
```

Authenticate and authorize sensitive operations independently. Use the same D1
database across consumers; validate origin before consuming a proof. An
authorized retry requires a new token; application idempotency is separate.

## Hono

```ts
import { Hono } from "hono";
import { edgeCheck, type EdgeCheckVariables } from "@edgecheck/hono";
const app = new Hono<{ Variables: EdgeCheckVariables }>();
app.use("/api/*", edgeCheck({
  issuer: "https://check.example.com",
  appId: "viewer",
  origins: ["https://app.example.com"],
}));
app.get("/api/data", c => c.json({ ok: true, app: c.get("edgecheck").aud }));
```

Handle CORS preflight before the guard. Middleware fails closed and attaches
verified claims only; it does not authenticate people or authorize resources.
For managed policies, monitor mode and optional Analytics Engine integrations,
use `appGuard` or `apiCheck` from the server package.

Use `verifier` directly for token-only consumers that enforce their own origin
policy. Pin issuer, app ID, provider and limited-use action on the server; never
take them from untrusted request input.

## Local browser verification

Run `npx playwright install chromium` once, then `npm run test:browser`.
The test uses the official Firebase SDK in Chromium, the real issuer and verifier,
an in-memory SQLite representation of D1, and mocked Turnstile verification.
It checks IndexedDB persistence across reload, forced refresh and limited-use
replay rejection. It does not contact production. It is not part of default CI.

For a migration from an API expecting a different credential header, specify the trusted `headerName: "X-Firebase-AppCheck"` option on `createRequestVerifier`, `edgeCheck`, `apiCheck` or `appGuard`. The default remains `X-App-Check`; do not accept both implicitly or weaken token validation. Configure the corresponding header in your API's CORS policy.
