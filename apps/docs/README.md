# OpenClientCheck documentation

English user and operator documentation built with [Nimbus](https://nimbus-docs.com/). The site is a fully prerendered Astro application. It does not run issuer or Admin code.

## Develop

Use Node.js 24.

```sh
npm ci
npm run dev
```

Edit the canonical plain Markdown in [`docs/guides/`](../../docs/guides) and [`docs/reference/`](../../docs/reference). Navigation is defined in `astro.config.ts`. The site prepares ignored `.generated-docs/` files, rewriting relative GitHub links to their website routes and letting Nimbus validate and render them. Never edit generated files. `docs/maintainers/` is not published. The site includes local search, light and dark appearance, Markdown pages, and machine-readable documentation indexes. Run the first build before linting so Nimbus generates its local lint configuration. In local dev, the site watches the canonical guides and reference. Use `npm run sync:docs` to regenerate the content on demand.

```sh
npm run build
npm run lint:docs
npm run typecheck
npm test
npm run preview
npm run deploy:dry-run
```

## Cloudflare Workers Builds

Connect the same OpenClientCheck repository to a **new** Worker named `openclientcheck-docs`. Use:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `apps/docs` |
| Build command | `npm run build` |
| Deploy command | `npm run deploy:check && npx wrangler deploy --config wrangler.jsonc` |
| Include watch paths | `apps/docs/*`, `docs/guides/*`, `docs/reference/*` |
| Build variable | `DOCS_SITE_URL=https://openclientcheck-docs.YOUR_SUBDOMAIN.workers.dev` |
| Build variable | `NODE_VERSION=24` |
| Non-production builds | Disabled |

Set the actual HTTPS origin without a trailing slash (not the example). Cloudflare installs dependencies before the build. Keep account and site name unique; do not select an existing issuer or Admin Worker. The explicit `--config wrangler.jsonc` is required to prevent Wrangler from picking up the repository-root issuer config. The separate Wrangler config serves only the `dist/` static assets and uses no database, AI, runtime Worker code or secrets. It does not modify existing domains, Workers or Access policies.

For an existing custom domain, attach it to the documentation Worker, set the exact production origin in `DOCS_SITE_URL`, and configure the custom-domain route separately. Do not expose an existing protected Admin or issuer through this site.

For a one-time local deployment using an authenticated Wrangler CLI:

```sh
npx wrangler login
npx wrangler whoami
export DOCS_SITE_URL="https://openclientcheck-docs.YOUR_SUBDOMAIN.workers.dev"
npm run deploy
```

Use the real address. After deployment, verify the homepage, search, nested guides, `/llms.txt`, `/sitemap-index.xml`, and a 404 page. For automatic deployments, use Workers Builds rather than a separate GitHub Actions deploy job. On an existing issuer connected to the same repository, configure its own include paths for runtime changes (for example `apps/issuer/*`, `packages/*`, `deploy/*`, `scripts/*`, `wrangler.json`, `package.json` and `package-lock.json`) so documentation edits do not redeploy it.

[Cloudflare monorepo setup](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/) · [Watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/)

The Nimbus scaffold is licensed under MIT (see LICENSE-NIMBUS); OpenClientCheck content and project code remain under the root project license.

The published guides and the GitHub-readable Markdown share one source of truth. Do not add deployment secrets, private configuration, or generated staging files to public content.
