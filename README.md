# OpenClientCheck

**An open-source Firebase App Check alternative, built on Cloudflare Workers.**

Self-hosted client attestation for web apps and custom APIs, with short-lived signed proofs and no required user accounts or Firebase project. [Compare Firebase App Check and OpenClientCheck](https://openclientcheck.andylee.tw/firebase-app-check-alternative/).

## Features

- Turnstile or a trusted custom attestation provider.
- RS256 or optional post-quantum ML-DSA JWTs (FIPS 204, RFC 9964), verified locally using cached public keys. [Choose a signing algorithm](docs/guides/deploy/keys.md#signing-algorithms).
- Single-app mode without a database; managed mode adds D1, limited-use tokens and a Kumo admin console.
- Optional security metrics, disabled by default.
- Standalone browser SDK and an adapter for the official Firebase App Check JavaScript SDK.

## Quick start

[Try the live demo](https://openclientcheck-demo.andylee.tw/) to compare protected requests with and without client verification. No installation or account required.

Requires Node.js 24.

```sh
npm ci
npm run setup
npm run dev
```

Open **http://localhost:8787**. Try the API with and without a token. Local development uses Turnstile test keys; never expose it publicly.

## Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fandylee830914%2Fopenclientcheck)

The button installs the public managed issuer, provisions separate registry and signing-key databases, and enrolls the first app. Prepare a Turnstile widget and a securely backed-up wrapping secret. The issuer generates its first signing key automatically; no private JWK is required.

For the optional private admin console, clone your deployment repository and run
`npm run admin:setup -- --key-operators you@example.com`. It plans a separate Worker using the same D1 registry and a private key-management service binding;
review the plan before applying it. See
[Admin installation](docs/guides/deploy/admin.md#guided-installation) for
Access, custom domains, and database-free installations.

To upgrade an existing installation, use the [update workflow](docs/guides/deploy/updates.md). It creates a reviewable PR without replacing your deployed resources.

## Integrate

Install the SDKs directly from npm in your application. Choose the browser SDK or Firebase adapter, and the server SDK or Hono middleware for your backend. See the [Quickstart](docs/guides/quickstart.md) and [latest release](https://github.com/andylee830914/openclientcheck/releases/latest).

| Package                     | Purpose                    |
| --------------------------- | -------------------------- |
| [`@openclientcheck/web`](https://www.npmjs.com/package/@openclientcheck/web)      | Standalone browser SDK     |
| [`@openclientcheck/firebase`](https://www.npmjs.com/package/@openclientcheck/firebase) | Firebase App Check adapter |
| [`@openclientcheck/server`](https://www.npmjs.com/package/@openclientcheck/server)   | Backend verification       |
| [`@openclientcheck/hono`](https://www.npmjs.com/package/@openclientcheck/hono)     | Hono middleware            |

### Firebase App Check

```sh
npm install @openclientcheck/firebase firebase@^13.5.0
```

Use the official SDK with a dedicated Firebase app instance for OpenClientCheck-protected APIs.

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

OpenClientCheck JWTs are not Firebase-issued tokens and cannot authorize Firebase services. See [Firebase integration](docs/guides/sdk/firebase.md) and [limited-use tokens](docs/guides/sdk/limited-use.md).

### Without Firebase

```sh
npm install @openclientcheck/web
```

```js
import { createClientCheck } from "@openclientcheck/web";

const client = createClientCheck({
  issuer: "https://check.example.com",
  appId: "viewer",
});
const token = await client.getToken();
await fetch("/api/data", { headers: { "X-App-Check": token } });
```

### Verify on your backend

```sh
npm install @openclientcheck/server
```

```js
import { createRequestVerifier } from "@openclientcheck/server";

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

Read the [official documentation](https://openclientcheck.andylee.tw/) for deployment, integration, and security guides. The [Nimbus site](apps/docs/README.md) includes searchable guides and Markdown for agents.

- [User guides and reference](docs/README.md)
- [Deployment](docs/guides/deploy/managed.md) and [isolated staging](docs/guides/deploy/staging.md)
- [Privacy](docs/reference/privacy.md) and [security](SECURITY.md)
- [Maintainer notes and release history](docs/maintainers/README.md)

A valid proof is not user authentication, proof of code integrity, or resource authorization. Reusable tokens can be replayed before expiry; use independent authorization and abuse limits. Cloudflare still processes network and browser signals. Review the privacy documentation before deploying.

## Repository layout

- `apps/issuer/`: public verification Worker and demo assets.
- `apps/admin/`: independent Access-protected Worker and admin UI.
- `apps/docs/`: static Nimbus documentation website (presentation only).
- `packages/`: installable SDK workspaces.
- `deploy/`: manual deployment templates and D1 migrations.
- `scripts/`: setup, deployment and maintenance commands.
- `examples/`: isolated compatibility fixture.
- `tests/`: automated and browser tests; `docs/`: canonical Markdown guides, reference, and maintainer notes.

The root `wrangler.json` is the Deploy to Cloudflare entry point.

## Development

```sh
npm test
npm run typecheck
npm run admin:build
npm run pack:check
```

Apache-2.0. Publication and production deployment are separate steps.
