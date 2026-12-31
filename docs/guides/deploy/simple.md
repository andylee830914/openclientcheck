---
title: "Deploy without a database"
description: "Run a single-app issuer without D1."
slug: "deploy/simple"
---

## Configure and deploy

1. Choose an unused Worker name in deploy/wrangler.simple.json (separate from the managed issuer). Determine its exact
   https://NAME.SUBDOMAIN.workers.dev origin or configure a custom domain.
2. Create a dedicated [Turnstile widget](https://dash.cloudflare.com/?to=/:account/turnstile)
   for your application hostname(s). For a demo include the Worker hostname.
3. Run `npm run setup -- production` once. Edit secrets.json locally.
   Keep SIGNING_KEY unchanged. Set SITE_KEY and TURNSTILE_SECRET to the real pair,
   ISSUER to the Worker HTTPS origin without trailing slash, APP_ID to your app ID,
   ORIGINS to comma-separated exact frontend HTTPS origins without paths or trailing slashes.
   Include ISSUER in ORIGINS only if using the built-in demo. For production remove
   apps/issuer/public/index.html and allow only your real client origins.
4. Run `npx wrangler login`, `npm run deploy:simple -- --dry-run`, then `npm run deploy:simple`.
   The deploy script uploads secrets via Wrangler. Back up secrets.json securely,
   never publish it or .dev.vars. Reuse the same keys across deploys.
5. Test both buttons with a real browser on the configured demo origin before rollout.
   Check that a disallowed origin cannot exchange a challenge.

Change the `RATE_PROFILE` variable to select a deployed traffic profile. [Traffic profiles](traffic.md) explains limits and cost boundaries.
