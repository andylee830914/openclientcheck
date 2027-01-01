---
title: "Firebase App Check adapter"
description: "Use Firebase's official CustomProvider with an OpenClientCheck issuer."
slug: "sdk/firebase"
---

## Install

```sh
npm install @openclientcheck/firebase firebase@^13.5.0
```

The [`@openclientcheck/firebase`](https://www.npmjs.com/package/@openclientcheck/firebase) adapter includes the matching browser SDK.

## Initialize a dedicated App Check instance

```js
import { initializeApp } from "firebase/app";
import { initializeAppCheck, getToken } from "firebase/app-check";
import { OpenClientCheckProvider } from "@openclientcheck/firebase";

const app = initializeApp(firebaseConfig, "openclientcheck-viewer");
const provider = new OpenClientCheckProvider({
  issuer: "https://check.example.com",
  appId: "viewer",
});
const appCheck = initializeAppCheck(app, {
  provider,
  isTokenAutoRefreshEnabled: false,
});
const { token } = await getToken(appCheck);
await fetch("/api/data", { headers: { "X-App-Check": token } });
```

These are OpenClientCheck-issued tokens, not Firebase-issued tokens. Do not use them to authorize Firebase services.

## Compatibility and caching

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

For an existing API that expects `X-Firebase-AppCheck`, configure the server's `headerName` explicitly. Do not accept both headers by default. See [server verification](server.md).
