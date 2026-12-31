---
title: "How verification works"
description: "Understand what a client proof establishes and what it does not."
slug: "concepts"
---

OpenClientCheck separates application verification from user authentication. The browser requests a provider challenge; the issuer verifies it; the consumer API validates the issuer's signed JWT.

## Trust boundaries

- **Browser:** public app ID, issuer URL, site key and a short-lived proof. Never place signing keys or provider secrets here.
- **Issuer:** validates the configured provider, allowed browser origins, app identity and token type. Keeps signing material private.
- **Consumer API:** pins issuer, app and allowed origins in server configuration. It verifies signatures locally with public JWKS. It still enforces user authentication, permissions and resource limits when needed.

## Token lifetime

Reusable proofs are cached by the client and valid for 30 minutes by default. Managed apps can configure a lifetime of 2 to 60 minutes. A valid reusable proof is not inherently single-use; anyone who obtains it may replay it until expiry within the enforced scope.

For sensitive actions, managed installations can issue [limited-use tokens](sdk/limited-use.md) valid for 60 seconds and bound to a server-pinned action. The backend atomically consumes the token's random identifier in D1.

## Turnstile

The issuer uses Cloudflare Turnstile by default. In Managed mode, the widget can complete a verification automatically or request human interaction. The SDK renders an accessible overlay only if interaction is needed. The server validates fresh attestations independently of the overlay.

## Anonymous, not identity

OpenClientCheck does not require an account, a tracking cookie, or a stable device identifier. Cloudflare still processes browser and network signals, tokens contain random identifiers and origin/time claims, and external application APIs may process additional data. Review [privacy and retention](../reference/privacy.md).
