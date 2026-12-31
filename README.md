# EdgeCheck

**Verify clients without identifying users.**

A self-hosted, privacy-conscious app attestation service for Cloudflare Workers. Protect public APIs with short-lived signed proofs, without requiring user accounts or a Firebase project.

## Features

- Turnstile or a trusted custom attestation provider.
- ES256 JWTs verified locally using cached public keys.
- Single-app mode without a database; managed mode adds D1, limited-use tokens and a Kumo admin console.
- Optional security metrics, disabled by default.
- Standalone browser SDK and an adapter for the official Firebase App Check JavaScript SDK.

## Quick start

Requires Node.js 24.

```sh
npm ci
npm run setup
npm run dev
```

Open **http://localhost:8787**. Try the API with and without a token. Local development uses Turnstile test keys; never expose it publicly.

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fandylee830914%2Fedgecheck)

The button installs the public managed issuer, provisions D1, applies migrations,
and enrolls the first app. Prepare a Turnstile widget and a signing key first.

For the optional private admin console, clone your deployment repository and run
`npm run admin:setup`. It plans a separate Worker using the same D1 registry;
review the plan before applying it. See
[Deployment and operations](docs/deployment.md#guided-admin-installation) for
Access, custom domains, and database-free installations.

## Integrate

These packages are local npm workspaces; they are **not yet published to npm**. Build local tarballs with `npm pack --workspaces` to try them in another project.

| Package               | Purpose                    |
| --------------------- | -------------------------- |
| `@edgecheck/web`      | Standalone browser SDK     |
| `@edgecheck/firebase` | Firebase App Check adapter |
| `@edgecheck/server`   | Backend verification       |
| `@edgecheck/hono`     | Hono middleware            |

### Firebase App Check

Use the official SDK with a dedicated Firebase app instance for EdgeCheck-protected APIs.

```js
import { initializeApp } from "firebase/app";
import { initializeAppCheck, getToken } from "firebase/app-check";
import { EdgeCheckProvider } from "@edgecheck/firebase";

const app = initializeApp(firebaseConfig, "edgecheck-viewer");
const provider = new EdgeCheckProvider({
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

EdgeCheck JWTs are not Firebase-issued tokens and cannot authorize Firebase services. See [SDK integration](docs/sdk.md) for migration and limited-use tokens.

### Without Firebase

```js
import { createAppCheck } from "@edgecheck/web";

const client = createAppCheck({
  issuer: "https://check.example.com",
  appId: "viewer",
});
const token = await client.getToken();
await fetch("/api/data", { headers: { "X-App-Check": token } });
```

### Verify on your backend

```js
import { createRequestVerifier } from "@edgecheck/server";

const verify = createRequestVerifier({
  issuer: "https://check.example.com",
  appId: "viewer",
  origins: ["https://app.example.com"],
});
export async function handler(request) {
  try {
    await verify(request);
  } catch {
    return new Response(null, { status: 401 });
  }
  return Response.json({ ok: true });
}
```

## Documentation

- [Deployment and operations](docs/deployment.md)
- [Isolated staging validation](docs/staging.md)
- [SDK integration](docs/sdk.md)
- [Privacy and deployment responsibilities](PRIVACY.md)
- [Agent access proposal](docs/agent-access.md) (research only)
- [Release notes](docs/releases/)

A valid proof is not user authentication, proof of code integrity, or resource authorization. Reusable tokens can be replayed before expiry; use independent authorization and abuse limits. Cloudflare still processes network and browser signals. Review the privacy documentation before deploying.

## Development

```sh
npm test
npm run typecheck
npm run admin:build
npm run pack:check
```

Apache-2.0. Publication and production deployment are separate steps.
