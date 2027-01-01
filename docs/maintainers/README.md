# Maintainer notes

These notes are visible to anyone with repository access, including public readers after publication. They are not included in the Nimbus site, search, sitemap or agent indexes. Keep deployment-specific details and secrets out of repository documentation.

- [Local development and verification](development.md)
- [Earlier preview upgrade](preview-upgrade.md)
- [Agent access proposal](agent-access.md) (research; not implemented)
- [Release notes](releases/)
- [Documentation site](../../apps/docs/README.md)

User-facing instructions live in [the canonical guides and reference](../README.md).

## Public demo deployment

The hosted demo uses `deploy/wrangler.demo.json`, a dedicated database-free Worker and a real Turnstile widget restricted to its hostname. Do not use this configuration for other installations. Use a separate ES256 signing key and keep its secret and the Turnstile credentials out of Git. No cron, KV, D1, or Analytics Engine binding is used.

Deploy reviewed upstream commits using `npm run deploy -- -c deploy/wrangler.demo.json` with a private `secrets.json` containing only demo credentials. The configuration limits CPU time and requests per Cloudflare location; these limits do not cap billable incoming Worker requests. Never reuse Connyaku or staging credentials.
