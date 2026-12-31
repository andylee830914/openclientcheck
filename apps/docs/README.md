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
```

## GitHub Pages

The documentation is deployed separately from the Cloudflare issuer and Admin.
The `Documentation` workflow builds and verifies the site on documentation
changes. It publishes only the verified `apps/docs/dist/` artifact from
`main` in the public upstream repository. Private repositories and pull
requests run validation without publishing.

After the repository is ready to go public:

1. In repository **Settings → Pages**, set **Source** to **GitHub Actions**.
2. In **Actions → Documentation**, select **Run workflow** on `main`.
3. Open the URL reported by the deployment. With the default project Pages
   URL it is `https://andylee830914.github.io/openclientcheck/`.

Future documentation changes merged to `main` publish automatically. No
Cloudflare Worker, API token, npm publication, or extra deployment secret is
required. The workflow uses the Pages configuration to resolve the production
URL, including any future custom domain.

### Test a project path locally

```sh
export DOCS_SITE_URL=https://andylee830914.github.io/openclientcheck
npm run build
npm test
npm run preview
```

Open `http://localhost:4321/openclientcheck/`. `DOCS_SITE_URL` contains the
complete public HTTPS URL, including any project path. Omit it for a local
root-path preview. For a custom domain, configure it in Pages settings, then
run the workflow again; it will use the domain and path provided by Pages.
When deployed beneath another site's domain root, discovery files stay
disabled so the project does not claim that root. The page Markdown and
`llms.txt` remain available beneath the project path.

After publishing, check the homepage, search, nested guides, `llms.txt`,
`sitemap-index.xml`, and the 404 page beneath the site's base URL.
See [Astro's GitHub Pages guide](https://docs.astro.build/en/guides/deploy/github/).

The Nimbus scaffold is licensed under MIT (see LICENSE-NIMBUS); OpenClientCheck content and project code remain under the root project license.

The published guides and the GitHub-readable Markdown share one source of truth. Do not add deployment secrets, private configuration, or generated staging files to public content.
