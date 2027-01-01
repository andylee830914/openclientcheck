# Local development and verification

Use Node.js 24 and install from the root workspace with `npm ci`.

```sh
npm test
npm run typecheck
npm run build
npm run admin:build
npm run staging:build
npm run pack:check
```

Run `npm run admin:demo` for the Kumo console on localhost only. It uses synthetic data and in-memory preferences; production Admin requires Cloudflare Access and never falls back to demo data.

## Local browser verification

Run `npx playwright install chromium` once, then `npm run test:browser`.
The test uses the official Firebase SDK in Chromium, the real issuer and verifier,
an in-memory SQLite representation of D1, and mocked Turnstile verification.
It checks IndexedDB persistence across reload, forced refresh and limited-use
replay rejection. It does not contact production. It is not part of default CI.

Use the [isolated staging guide](../guides/deploy/staging.md) for actual Cloudflare verification. Keep separate test credentials and do not send production load.

## Documentation

Edit only the plain Markdown pages in `docs/guides` and `docs/reference`. The website prepares temporary MDX files from the Markdown at build time, resolves relative links to website routes, and uses Nimbus for rendering and linting. See [site setup](../../apps/docs/README.md). Public docs should describe implemented features, not proposals.

## Release review

Review Git history for credentials/private content, dependencies and licensing; verify release tags and package names. [Follow the SDK release checklist](npm-release.md) before publishing. Never publish packages automatically from regular CI. Release notes go under [releases](releases/), not in the root README. Keep the independently deployed staging environment separate from production.
