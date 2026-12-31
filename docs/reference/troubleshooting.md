---
title: "Troubleshooting"
description: "Resolve common verification, deployment and configuration issues."
slug: "troubleshooting"
---

## The browser returns 403

Check that the actual frontend's exact origin is allowed for the registered, enabled app. Verify that the Turnstile widget allows its hostname, the site key and secret belong to the same widget, and the issuer URL and app ID match the SDK settings. Do not use Cloudflare test keys on a public Worker.

## The protected API returns 401

Check that the request contains the configured header, issuer, app audience and permitted origin. Confirm the JWKS endpoint is accessible. Do not reuse a limited-use token or send a Firebase-issued token to an OpenClientCheck verifier (or the reverse).

## Too many requests

429 is a rate limit, not an automatic ban. Wait for the reported Retry-After interval and SDK cooldown; do not start another Turnstile challenge immediately. Review the application profile, shared-IP traffic, and outer issuer limits before raising them. See [traffic profiles](../guides/deploy/traffic.md).

## Admin returns 401 or 403

Verify that Cloudflare Access is enabled for all paths on the independent Admin Worker, and that your account is allowed. Confirm the signed Access team domain and audience in the generated Admin configuration. Never disable issuer verification to repair Admin access.

## Deploy fails

Confirm the selected Worker name matches the config and the chosen Cloudflare account is correct. Button installs must bind two separate D1 databases and apply pending native migrations; existing installations must keep their signing ring, wrapping secret, databases and app configuration. Inspect a dry run before deployment. See [managed deployment](../guides/deploy/managed.md) and [staging](../guides/deploy/staging.md).

## Report an issue

Use the [source repository](https://github.com/andylee830914/openclientcheck) to report project issues. For vulnerabilities, follow the [security reporting guidance](security.md) without posting credentials, proofs or private exploit details.
