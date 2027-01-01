---
title: "Quickstart"
description: "Run OpenClientCheck locally and verify your first proof."
slug: "quickstart"
---

## Try the live demo

Try the interactive demo on the [documentation homepage](index.md), or open the [standalone demo](https://openclientcheck-demo.andylee.tw/) to try real Turnstile verification without installing anything. Select **Send without verification** to see HTTP 401, then **Verify and send request** to complete the security check and see HTTP 200.

The demo uses its own application and signing key, has no database or optional verification analytics, and is rate limited. It is for evaluation only, not for protecting your application. Deploy your own issuer for real integrations.

You need Node.js 24, npm, Git and access to the source repository to run your own local issuer.

## Run the issuer

```sh
git clone https://github.com/andylee830914/openclientcheck.git
cd openclientcheck
npm ci
npm run setup
npm run dev
```

Open [http://localhost:8787](http://localhost:8787) exactly. Select **Send without verification** to confirm HTTP 401. Then select **Verify and send request** to confirm HTTP 200.

The development setup uses Cloudflare's test Turnstile keys. The real Turnstile script still needs network access. Do not expose the local server publicly or use these keys in production.

The setup command creates `deploy/.dev.vars` with a local signing key and refuses to overwrite it. Keep the file private. If you previously generated a root `.dev.vars`, move it to `deploy/.dev.vars` instead of regenerating your key.

## Install the SDKs

After the first public npm release, install the packages your application needs:

```sh
npm install @openclientcheck/web
npm install @openclientcheck/server
# Optional adapters (install only if used).
npm install @openclientcheck/firebase
npm install @openclientcheck/hono
```

Before publication, or to evaluate an unreleased source revision, build and
verify local tarballs from the repository:

```sh
npm ci
npm run sdk:pack -- --output ./sdk-artifacts
```

Install matching tarballs together when dependencies refer to each other.
Use matching issuer and verifier versions.

| Package | Purpose |
| --- | --- |
| `@openclientcheck/web` | Browser verification |
| `@openclientcheck/server` | Backend JWT verification |
| `@openclientcheck/firebase` | Firebase App Check SDK adapter |
| `@openclientcheck/hono` | Hono middleware |

## Next steps

[Deploy a managed issuer](deploy/managed.md) or try a [database-free issuer](deploy/simple.md). Follow the [browser SDK](sdk/web.md) and [server verification](sdk/server.md) guides to protect a real API.
