---
title: "Attestation providers"
description: "Choose Turnstile or a trusted private custom verification service."
slug: "sdk/providers"
---

The issuer selects the provider. Production defaults to Turnstile. Managed
apps select it per app in the console. In single-app mode use PROVIDER in
the issuer config. Debug is a separate development-only credential path.
The backend checks signed token type and provider. The pre-v0.4 type with
no provider claim is accepted only by the Turnstile verifier.

## Bring your own verification service

Deploy your own trusted Worker and bind it privately on the issuer:

```json
"services": [{"binding":"CUSTOM_PROVIDER","service":"my-attestation-service"}]
```

In single-app mode set PROVIDER to custom. In managed mode choose Custom
in the admin console. No Turnstile key pair is needed for this app.
A browser integrates a proof callback, while the backend pins the provider:

```js
// Browser
const client = createClientCheck({
  issuer,
  appId,
  provider: "custom",
  challenge: async () => obtainFreshProof(),
});
// Backend
const verify = verifier(issuer, appId, undefined, { provider: "custom" });
```

The issuer sends POST /verify through the binding with exactly
`{appId, origin, proof}`. The proof must be a nonempty string up to 2048
characters within the 4096-byte exchange request. The service must
independently authenticate the proof, enforce expiry and replay protections,
and validate its binding to the requested app and origin. Return HTTP 200
with `{success:true,appId,origin}` only after verification. Return HTTP 200
with `{success:false}` on invalid evidence. Service failures return a 503
to the client. Never trust a client-supplied success flag. There is no
fallback to another production provider.

The browser demo covers Turnstile only. Custom deployments must supply their
own proof service and browser adapter. The service receives no cookies or
debug secrets from OpenClientCheck. Review its data handling separately. Use a
new app ID for a migration that requires simultaneous support for different
proof types. The built-in /protected endpoint is a demonstration, not a
replacement for pinning your own backend's issuer, app ID and provider.
