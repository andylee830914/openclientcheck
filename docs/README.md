# Documentation

This directory is the canonical source for OpenClientCheck documentation. The Nimbus site publishes **only** the Markdown in `guides/` and `reference/` as generated website content. The site builds a disposable MDX version with resolved website links; no second content copy is tracked in Git.

## Get started
- [Overview](guides/index.md)
- [Quickstart](guides/quickstart.md)
- [How verification works](guides/concepts.md)

## Deploy
- [Managed issuer on Cloudflare](guides/deploy/managed.md)
- [Single-app issuer without D1](guides/deploy/simple.md)
- [Admin console](guides/deploy/admin.md)
- [Staging and validation](guides/deploy/staging.md)
- [Traffic and cost protection](guides/deploy/traffic.md)
- [Optional security metrics](guides/deploy/metrics.md)
- [Signing key rotation](guides/deploy/keys.md)
- [Update an installation](guides/deploy/updates.md)

## Integrate
- [Browser SDK](guides/sdk/web.md)
- [Server SDK and Hono middleware](guides/sdk/server.md)
- [Firebase App Check adapter](guides/sdk/firebase.md)
- [Limited-use tokens](guides/sdk/limited-use.md)
- [Attestation providers](guides/sdk/providers.md)

## Reference
- [Issuer HTTP API](reference/api.md)
- [Configuration](reference/configuration.md)
- [Security model](reference/security.md)
- [Privacy](reference/privacy.md)
- [Troubleshooting](reference/troubleshooting.md)

## Maintainers
- [Development, research and release notes](maintainers/README.md) (not part of the published documentation site)
- [Nimbus site development and deployment](../apps/docs/README.md)

Keep relative Markdown links and each page's stable `slug` frontmatter. GitHub can render the same source and the Nimbus build maps internal document links to website routes. Update the source instead of editing generated output.
