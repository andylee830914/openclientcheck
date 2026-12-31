---
title: "OpenClientCheck"
description: "Verify clients without identifying users."
slug: "index"
---

OpenClientCheck is a self-hosted client attestation service for Cloudflare Workers. It issues short-lived, signed proofs to help protect public APIs, without requiring users to sign in or a Firebase project.

**Developer preview.** The npm SDKs are not published yet. Follow the [Quickstart](quickstart.md) to evaluate matching issuer and SDK versions.

## Get started

- [Quickstart](quickstart.md) — run the local issuer and verify your first request.
- [Deploy to Cloudflare](deploy/managed.md) — create an issuer with a managed application registry.
- [Browser SDK](sdk/web.md) — add client verification to a web application.
- [Server verification](sdk/server.md) — validate every protected request in your backend.

## How it works

1. Your application requests a fresh attestation through Turnstile or a trusted custom provider.
2. Your issuer verifies the attestation and signs a short-lived ES256 JWT.
3. Your application sends the JWT in an `X-App-Check` header.
4. Your API verifies the signature, issuer, application and origin using cached public keys.

No database lookup is required to verify a reusable token. Managed installations can also issue limited-use, action-bound tokens backed by atomic D1 consumption.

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

Licensed under Apache-2.0. [Source repository](https://github.com/andylee830914/openclientcheck).
