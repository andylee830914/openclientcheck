# SDK integration

The npm workspace packages are an unpublished developer preview. No registry
scope is reserved or assumed. Run `npm ci`; inspect tarballs with
`npm run pack:check` or create local tarballs using `npm pack --workspaces`.
Install dependent package tarballs together when testing in another project.

For the earlier unpublished EdgeCheck preview, update `@edgecheck/*` imports
to `@openclientcheck/*`. The Firebase adapter now exports
`OpenClientCheckProvider` and `getOpenClientCheckLimitedUseToken`; the Hono
adapter exports `openClientCheck` and `OpenClientCheckVariables` and exposes
claims under `openclientcheck`. The standalone SDK also retains the earlier `createAppCheck` alias. The default
`X-App-Check` header is unchanged. Use matching issuer and verifier versions;
pre-rename preview tokens are not supported.

## Standalone web SDK

`createClientCheck({ issuer, appId, siteKey?, container?, appearance?, provider?, challenge?, debugToken?, isTokenAutoRefreshEnabled? })`
returns a client with `getToken(force?)`, `getLimitedUseToken(action)`, and
`stop()`.

With only an issuer and app ID, the SDK reads public configuration and lazily
loads Turnstile when a challenge is needed. Managed Turnstile uses
`appearance: "interaction-only"` by default: the SDK mounts the real widget
without showing a verification panel. The official before-interactive
callback opens an accessible native modal with a translucent backdrop only
when visitor interaction is required. The panel stays open while the proof
is exchanged for a JWT; success, failure, timeout, cancellation or
`stop()` remove it and restore focus. Cancellation is not a bypass and
no protected request should proceed without a verified JWT. Invisible
widgets never open the modal. Older browsers without native dialogs fall
back to inline rendering.

Provide a `container` selector or element to own the widget's placement
instead of the SDK modal. With an explicit container you can choose
`appearance: "always"`, `"execute"`, or `"interaction-only"`.
Custom providers require `provider: "custom"` and a fresh `challenge`
callback; the built-in Turnstile modal is not used with them.
Proofs and tokens are never put in URLs.

Concurrent regular calls share one exchange. The regular token is cached in
memory (30 minutes by default); force refresh bypasses that cache. Auto-refresh
is opt-in or inherits issuer policy and uses jitter around half the lifetime.
A 429 or temporary failure creates a bounded cooldown; subsequent calls do not
start another challenge while the cooldown is active. Handle
`ClientCheckRetryError` (status, retryAfterMs) without retrying sooner. An
already-valid cached regular token can still be returned on demand before its
expiry. Force refresh and limited-use requests never substitute a cached proof.
Call `stop()` on teardown to cancel pending widget verification and stop
the SDK refresh timer. Firebase integrations can call
`provider.stop()` to cancel its pending OpenClientCheck verification;
disable Firebase's own auto-refresh separately.

## Firebase compatibility

`OpenClientCheckProvider` uses Firebase's official `CustomProvider`. OpenClientCheck
exchanges an attestation for its own JWT and returns the expiration timestamp.
The official SDK owns reusable token caching, refresh and token-change listeners.
Firebase JS SDK 13.5.0 is used in compatibility tests. This is an experimental
integration, not an officially supported Firebase token format.

Use a dedicated, stable Firebase app name scoped to the OpenClientCheck issuer and
app ID. Do not reuse an existing Firebase app instance or cache that previously
held Firebase-issued tokens, or share the name between different issuers/apps.
Do not initialize Firebase products on this dedicated app. Their servers do
not accept OpenClientCheck JWTs. Keep the original Firebase app/provider for those
services.

Do not enable Firebase's global App Check debug mode for the OpenClientCheck app.
For authorized OpenClientCheck development, pass an OpenClientCheck debug secret via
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
import { getOpenClientCheckLimitedUseToken } from "@openclientcheck/firebase";
const { token: limitedToken } = await getOpenClientCheckLimitedUseToken(
  provider,
  "notebook.generate",
);
```

Firebase's limited-use API does not pass an OpenClientCheck action to CustomProvider;
do not use it for OpenClientCheck replay protection. The explicit helper requests a
fresh, action-bound token outside Firebase's ordinary cache.

On the server, construct a verifier with trusted, fixed options:

```js
import { createRequestVerifier } from "@openclientcheck/server";
const verify = createRequestVerifier({
  issuer: "https://check.example.com",
  appId: "viewer",
  origins: ["https://app.example.com"],
  limited: { db: env.DB, action: "notebook.generate" },
});
const claims = await verify(request);
```

Authenticate and authorize sensitive operations independently. Use the same D1
database across consumers; validate origin before consuming a proof. An
authorized retry requires a new token; application idempotency is separate.

## Hono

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

## Local browser verification

Run `npx playwright install chromium` once, then `npm run test:browser`.
The test uses the official Firebase SDK in Chromium, the real issuer and verifier,
an in-memory SQLite representation of D1, and mocked Turnstile verification.
It checks IndexedDB persistence across reload, forced refresh and limited-use
replay rejection. It does not contact production. It is not part of default CI.

For a migration from an API expecting a different credential header, specify the trusted `headerName: "X-Firebase-AppCheck"` option on `createRequestVerifier`, `openClientCheck`, `apiCheck` or `appGuard`. The default remains `X-App-Check`; do not accept both implicitly or weaken token validation. Configure the corresponding header in your API's CORS policy.
