---
title: "Firebase App Check vs OpenClientCheck"
description: "An open-source Firebase App Check alternative for web apps and custom APIs, built on Cloudflare Workers and Turnstile."
seoTitle: "Firebase App Check vs OpenClientCheck: Self-hosted alternative"
seoDescription: "Compare Firebase App Check, Cloudflare Turnstile and OpenClientCheck. Deploy a self-hosted App Check alternative and protect your own web APIs without a Firebase project."
slug: "firebase-app-check-alternative"
---

If you are moving a web application away from Firebase, or building a new API on Cloudflare Workers, you may still want to verify the clients that access your backend without requiring users to sign in. OpenClientCheck provides that layer: an Apache-2.0 licensed issuer that you deploy to your own Cloudflare account, together with browser and server SDKs published on npm.

[Firebase App Check](https://firebase.google.com/docs/app-check) is a managed Google service with native mobile attestation and integrations for Firebase products. OpenClientCheck is an independent alternative for the web and custom APIs. It does not replace the Firebase security model or provide native device attestation.

[Try the live demo](https://openclientcheck-demo.andylee.tw/) without an account, or [deploy your own issuer](deploy/managed.md).

## Compare Firebase App Check, Turnstile and OpenClientCheck

These tools solve related but distinct problems. Turnstile is a challenge provider. Firebase App Check and OpenClientCheck exchange attestation evidence for API credentials that can be reused within their configured lifetime.

| Capability | Firebase App Check | Cloudflare Turnstile | OpenClientCheck |
| --- | --- | --- | --- |
| Hosted verification | Managed by Google | Managed by Cloudflare | Issuer hosted in your Cloudflare account |
| Web verification | reCAPTCHA Enterprise or a custom provider | Browser challenges | Turnstile or a trusted custom provider |
| Native iOS and Android attestation | Built in | Not a native device attestation service | Not currently supported |
| Reusable API credential | Firebase App Check token | No; challenge token intended for one redemption | Short-lived signed JWT |
| Custom backend | Supported | Server calls Siteverify for the challenge | Local JWT verification using cached public keys |
| Firebase services | Supported integrations | Not directly | Not supported |
| Application signing keys | Google-managed App Check issuer | Not applicable | Your keys, with managed rotation available |
| Source code | Managed service; client SDKs available | Managed verification service | Apache-2.0 issuer and SDKs; Turnstile remains a managed dependency |

Official references: [Firebase App Check overview](https://firebase.google.com/docs/app-check), [Firebase custom backend verification](https://firebase.google.com/docs/app-check/custom-resource-backend) and [Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## Why not use Turnstile alone?

For a contact form or sign-up form, Turnstile may already be the simplest option. Its challenge token must be validated through Cloudflare's Siteverify endpoint and has a short lifetime. It is intended to be redeemed once.

An interactive web application often sends many API requests after a single successful challenge. OpenClientCheck verifies the challenge on the issuer, issues a short-lived JWT, and caches that JWT in the browser SDK. Your API verifies each request against the issuer's public keys, without contacting the challenge service on every regular request. Managed installations can also issue [limited-use tokens](sdk/limited-use.md) for actions that need atomic replay prevention.

Cloudflare also provides a [Turnstile provider for Firebase App Check](https://github.com/cloudflare/turnstile-firebase-app-check) that integrates Turnstile into Firebase's existing token flow. That is useful when you still need Firebase-issued credentials. OpenClientCheck instead issues its own tokens and does not require a Firebase project.

## When to choose OpenClientCheck

- You protect web APIs, including APIs used by visitors who have no account.
- You want an issuer deployed within your own Cloudflare account, with your own app registry and signing keys.
- You want locally verified JWTs, configurable issuer traffic profiles, optional metrics or [limited-use proofs](sdk/limited-use.md) without building a token service from scratch.
- You want RS256 compatibility or optional [post-quantum ML-DSA signing](deploy/keys.md#signing-algorithms).

Choose Firebase App Check instead if your backend relies on Google-managed Firebase resources or if you require native Android Play Integrity or Apple App Attest. Choose Turnstile alone if your use case only needs challenge verification on occasional individual actions.

## Migrate a custom web API

1. [Deploy a managed issuer on Cloudflare](deploy/managed.md), or use the [database-free deployment](deploy/simple.md) for a single app with reusable tokens. Register your app and its allowed origins.
2. In your web application, install the standalone SDK:

   ```sh
   npm install @openclientcheck/web
   ```

   Follow the [browser SDK guide](sdk/web.md) to request a token before calling your API. If you already use the official Firebase App Check JavaScript SDK, the [Firebase adapter](sdk/firebase.md) can supply OpenClientCheck tokens through a dedicated custom provider instance.
3. In your backend, install the server verifier:

   ```sh
   npm install @openclientcheck/server
   ```

   [Configure verification](sdk/server.md) with your issuer URL, app ID and trusted origins. The default credential header is `X-App-Check`; an existing `X-Firebase-AppCheck` header can be configured explicitly. The token issuer and signature verification must also change; renaming a header alone is not a migration.
4. Test token acquisition, missing or invalid tokens, expiration and origin enforcement in staging before switching production traffic. Keep Firebase App Check in place for any Firebase services that still need it.

## Cost and security boundaries

OpenClientCheck is open source, not a hosted verification service bundled with a subscription. Turnstile and the Cloudflare resources you deploy have their own quotas, usage limits and billing rules. Simple mode has no issuer database; managed mode uses Cloudflare D1. See [traffic and cost protection](deploy/traffic.md) for rate-limit profiles and edge protections.

Client attestation is one security layer, not a guarantee that a user is human or a request is harmless. Reusable JWTs can be replayed before they expire. Always retain your own authentication, authorization and resource-specific limits where appropriate. Refer to the [security model](../reference/security.md) and [privacy guide](../reference/privacy.md).

## Get started

Open the [Quickstart](quickstart.md), [source repository](https://github.com/andylee830914/openclientcheck), or [latest stable release](https://github.com/andylee830914/openclientcheck/releases/latest). The browser, server, Firebase and Hono SDKs are all available on npm; see the [installation overview](quickstart.md#install-the-sdks).
