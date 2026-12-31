---
title: "Security model"
description: "Use OpenClientCheck as one layer in your application's protection."
slug: "security"
---

OpenClientCheck provides application attestation, not user authentication or proof of
code integrity. Do not treat a valid JWT as authorization to perform an action.
Configure independent authentication, resource authorization and rate limits.

## Reporting vulnerabilities

Use the repository's private security reporting feature when available. If it
is unavailable, open an issue requesting a private reporting channel without
including exploit details, secret keys, credentials, or user data.

Test only infrastructure you own or have permission to test. Use isolated
staging installations and bounded traffic, never production applications.

## Operational boundaries

Keep signing keys, provider secrets, API tokens and debug secrets out of Git,
logs and client code. Validate origin and action against trusted configuration.
Limited-use tokens require shared atomic D1 consumption. Key rotation must retain
the documented overlap. Read the [deployment guide](../guides/deploy/managed.md) and
[privacy considerations](privacy.md).


## Rate limits and authorization

App verification does not establish user identity, resource access or a strict global traffic budget. Enforce independent authentication where needed and set resource-specific limits on expensive operations. [Traffic and cost protection](../guides/deploy/traffic.md) covers rate-limit profiles and upstream Cloudflare controls.


Review [configuration and supported boundaries](configuration.md). Native device attestation, persistent anonymous sessions, and native mobile SDKs are not currently included.
