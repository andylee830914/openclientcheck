---
title: "Browser SDK"
description: "Acquire client proofs and integrate Turnstile without handling widget rendering yourself."
slug: "sdk/web"
---

## Install

```sh
npm install @openclientcheck/web
```

[`@openclientcheck/web`](https://www.npmjs.com/package/@openclientcheck/web) is available on npm.

## Initialize the client

```js
import { createClientCheck, ClientCheckRetryError } from "@openclientcheck/web";

const client = createClientCheck({
  issuer: "https://check.example.com",
  appId: "viewer",
});

async function loadData() {
  const token = await client.getToken();
  return fetch("/api/data", {
    headers: { "X-App-Check": token },
  });
}

try {
  const response = await loadData();
  if (!response.ok) throw new Error("Request failed");
} catch (error) {
  if (error instanceof ClientCheckRetryError) {
    // Show a retry message. Do not retry before error.retryAfterMs.
  } else {
    // Handle verification or network errors without bypassing verification.
  }
}
```

By default, the SDK lazily discovers configuration and loads Turnstile when
you first request a token. Await the token before sending the request. If verification fails or the user cancels, abort the protected request.

## Options and behavior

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
memory (30 minutes by default); force refresh bypasses that cache.

Choose when the SDK verifies the client:

- `isTokenAutoRefreshEnabled: true`: starts verification when the SDK is
  initialized, then renews in the background around half the token lifetime.
  An immediate `getToken()` joins the same exchange.
- `isTokenAutoRefreshEnabled: false`: only obtains tokens when requested;
  it never schedules background renewal.
- Omit the option (default): no startup requests; after the first successful
  exchange, follow the issuer's auto-refresh policy.

The explicit opt-in matches Firebase App Check's eager initialization behavior.
The Firebase adapter delegates initialization and renewal to the Firebase SDK.
Every protected request must still await `getToken()`, even with prefetching.
If initial background verification fails, the next explicit request can retry
subject to the exchange cooldown. Renewal uses jitter to spread traffic.
A 429 or temporary failure creates a bounded cooldown; subsequent calls do not
start another challenge while the cooldown is active. Handle
`ClientCheckRetryError` (status, retryAfterMs) without retrying sooner. An
already-valid cached regular token can still be returned on demand before its
expiry. Force refresh and limited-use requests never substitute a cached proof.
Call `stop()` on teardown to cancel pending widget verification and stop
the SDK refresh timer. Firebase integrations can call
`provider.stop()` to cancel its pending OpenClientCheck verification;
disable Firebase's own auto-refresh separately.

Configure the actual Turnstile widget mode in Cloudflare. The SDK option `appearance` controls placement and visibility, not the widget's verification strategy. Managed mode with `interaction-only` is recommended for an unobtrusive challenge and human fallback. Invisible widgets have no manual-interaction UI.

When using strict CSP, allow the required Turnstile script and frame origins according to [Cloudflare's CSP guidance](https://developers.cloudflare.com/turnstile/reference/content-security-policy/).


## Use the browser asset without npm

The same browser SDK is served as `/sdk.js` by the issuer. Copy `apps/issuer/public/sdk.js` into your application if a package manager is not available. The SDK discovers public configuration when needed, so loading the Turnstile script manually is optional. Do not load it twice or expose provider secrets.
