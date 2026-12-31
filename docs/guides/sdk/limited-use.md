---
title: "Limited-use tokens"
description: "Obtain and atomically consume a fresh action-bound token."
slug: "sdk/limited-use"
---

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


## Protect a high-cost operation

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
