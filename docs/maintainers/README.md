# Maintainer notes

These notes are visible to anyone with repository access, including public readers after publication. They are not included in the Nimbus site, search, sitemap or agent indexes. Keep deployment-specific details and secrets out of repository documentation.

- [Local development and verification](development.md)
- [Earlier preview upgrade](preview-upgrade.md)
- [Agent access proposal](agent-access.md) (research; not implemented)
- [SDK release checklist](npm-release.md)
- [Release notes](releases/)
- [Documentation site](../../apps/docs/README.md)

User-facing instructions live in [the canonical guides and reference](../README.md).

## Public demo deployment

The hosted demo uses `deploy/wrangler.demo.json`, a dedicated database-free Worker and a real Turnstile widget restricted to the demo and documentation hostnames (`openclientcheck-demo.andylee.tw` and `openclientcheck.andylee.tw`). Do not use this configuration for other installations. Use a separate RS256 signing key and keep its secret and the Turnstile credentials out of Git. No cron, KV, D1, or Analytics Engine binding is used.

Deploy reviewed upstream commits using `npm run deploy -- -c deploy/wrangler.demo.json` with a private `secrets.json` containing only demo credentials. The configuration limits CPU time and requests per Cloudflare location, disables the workers.dev endpoint, and uses its own custom domain. The zone applies a hostname-scoped WAF rate limit of 30 requests per 10 seconds per IP with a 10-second block. These limits are not a global spending cap. Never reuse Connyaku or staging credentials.
