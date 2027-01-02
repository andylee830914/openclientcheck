---
title: "Quickstart"
description: "Run OpenClientCheck locally and verify your first proof."
slug: "quickstart"
---

## Try the live demo

Try the interactive demo on the [documentation homepage](index.md), or open the [standalone demo](https://openclientcheck-demo.andylee.tw/) to try real Turnstile verification without installing anything. Select **Send without verification** to see HTTP 401, then **Verify and send request** to complete the security check and see HTTP 200.

The demo uses its own application and signing key, has no database or optional verification analytics, and is rate limited. It is for evaluation only, not for protecting your application. Deploy your own issuer for real integrations. If you are migrating from Firebase App Check, see the [comparison and migration guide](firebase-app-check-alternative.md).

You need Node.js 24, npm, Git and access to the source repository to run your own local issuer.

## Run the issuer

Use a [stable release](https://github.com/andylee830914/openclientcheck/releases/latest) of the issuer. The command below uses `v0.8.0`.

```sh
git clone --branch v0.8.0 https://github.com/andylee830914/openclientcheck.git
cd openclientcheck
npm ci
npm run setup
npm run dev
```

Open [http://localhost:8787](http://localhost:8787) exactly. Select **Send without verification** to confirm HTTP 401. Then select **Verify and send request** to confirm HTTP 200.

The development setup uses Cloudflare's test Turnstile keys. The real Turnstile script still needs network access. Do not expose the local server publicly or use these keys in production.

The setup command creates `deploy/.dev.vars` with a local signing key and refuses to overwrite it. Keep the file private. If you previously generated a root `.dev.vars`, move it to `deploy/.dev.vars` instead of regenerating your key.

## Install the SDKs

Install the SDKs from the public npm registry in your own project. Use Node.js 24 and keep the issuer and SDK versions compatible.

For a standalone web app:

```sh
npm install @openclientcheck/web
```

For an API that verifies tokens:

```sh
npm install @openclientcheck/server
```

If you use Firebase App Check or Hono, install the corresponding adapter instead:

```sh
# Firebase App Check adapter
npm install @openclientcheck/firebase firebase@^13.5.0
# Hono middleware
npm install @openclientcheck/hono hono@^4.13.28
```

The adapters install their matching OpenClientCheck SDK dependencies automatically.
For an exact version, append `@0.8.0` to the OpenClientCheck package name.

| Package | Purpose |
| --- | --- |
| [`@openclientcheck/web`](https://www.npmjs.com/package/@openclientcheck/web) | Browser verification |
| [`@openclientcheck/server`](https://www.npmjs.com/package/@openclientcheck/server) | Backend JWT verification |
| [`@openclientcheck/firebase`](https://www.npmjs.com/package/@openclientcheck/firebase) | Firebase App Check SDK adapter |
| [`@openclientcheck/hono`](https://www.npmjs.com/package/@openclientcheck/hono) | Hono middleware |

## Next steps

[Deploy a managed issuer](deploy/managed.md) or try a [database-free issuer](deploy/simple.md). Follow the [browser SDK](sdk/web.md) and [server verification](sdk/server.md) guides to protect a real API.
