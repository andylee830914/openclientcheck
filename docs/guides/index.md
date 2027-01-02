---
title: "OpenClientCheck"
description: "An open-source Firebase App Check alternative for web apps and APIs."
seoTitle: "Open-source Firebase App Check Alternative"
seoDescription: "Open-source, self-hosted Firebase App Check alternative for web apps and APIs, powered by Cloudflare Workers and Turnstile, with optional post-quantum ML-DSA signing."
slug: "index"
---

OpenClientCheck is an open-source, self-hosted client attestation service built for Cloudflare Workers. It helps protect web apps and custom APIs with short-lived signed proofs, without requiring users to sign in or a Firebase project.

Verify clients without identifying users. Use the standalone browser SDK, or integrate the [Firebase App Check JavaScript SDK](sdk/firebase.md) through its custom provider. OpenClientCheck does not issue tokens accepted by Firebase services or replace native device attestation.

Install the SDKs directly from npm: [`@openclientcheck/web`](https://www.npmjs.com/package/@openclientcheck/web), [`@openclientcheck/server`](https://www.npmjs.com/package/@openclientcheck/server), [`@openclientcheck/firebase`](https://www.npmjs.com/package/@openclientcheck/firebase), [`@openclientcheck/hono`](https://www.npmjs.com/package/@openclientcheck/hono). Follow the [Quickstart](quickstart.md) to install matching issuer and SDK versions.

## Get started

- [Live Demo](https://openclientcheck-demo.andylee.tw/) — open the standalone demo, or try it directly on the documentation homepage.
- [Quickstart](quickstart.md) — run the local issuer and verify your first request.
- [Firebase App Check alternative](firebase-app-check-alternative.md) — compare the options and learn how to migrate your web API.
- [Deploy to Cloudflare](deploy/managed.md) — create an issuer with a managed application registry.
- [Browser SDK](sdk/web.md) — add client verification to a web application.
- [Server verification](sdk/server.md) — validate every protected request in your backend.

## How it works

1. Your application requests a fresh attestation through Turnstile or a trusted custom provider.
2. Your issuer verifies the attestation and signs a short-lived JWT using RS256 or ML-DSA.
3. Your application sends the JWT in an `X-App-Check` header.
4. Your API verifies the signature, issuer, application and origin using cached public keys.

No database lookup is required to verify a reusable token. Managed installations can also issue limited-use, action-bound tokens backed by atomic D1 consumption.

## Post-quantum signing

Use RS256 for broad backend compatibility, or opt into NIST-standardized ML-DSA for quantum-resistant token signatures. OpenClientCheck supports ML-DSA-44, ML-DSA-65 and ML-DSA-87 through native Web Crypto. No separate cryptography service is required.

Short-lived app attestation tokens do not need post-quantum signatures for every deployment. Choose the algorithm that fits your compatibility, security and request size requirements. See [signing algorithms and key rotation](deploy/keys.md#signing-algorithms).

## Choose a deployment mode

| | Simple | Managed |
| --- | --- | --- |
| Applications | One | Multiple |
| Database | None | Cloudflare D1 |
| Reusable tokens | Yes | Yes |
| Limited-use tokens | No | Yes |
| Admin console | Not required | Optional |

Both modes use Turnstile by default, configurable traffic profiles, and the same public SDK API. See [security boundaries](../reference/security.md) before deploying.

## Project

Licensed under Apache-2.0. [Source repository](https://github.com/andylee830914/openclientcheck) · [Stable releases](https://github.com/andylee830914/openclientcheck/releases/latest).
