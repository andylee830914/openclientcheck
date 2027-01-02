import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import nimbus, {
  defineConfig as defineNimbusConfig,
} from "@cloudflare/nimbus-docs";
import { tableScroll } from "@cloudflare/nimbus-docs/markdown";
import { isPublicSource, publicDirectories, syncDocs } from "./scripts/sync-docs.mjs";

const siteUrl = new URL(process.env.DOCS_SITE_URL || "http://localhost:4321");
const base = siteUrl.pathname.replace(/\/+$/, "") || "/";

const nimbusConfig = defineNimbusConfig({
  site: siteUrl.origin,
  // A project Pages site does not own the github.io domain root.
  ...(base !== "/" ? { agents: { discovery: false } } : {}),
  title: "OpenClientCheck",
  description: "Open-source, self-hosted client attestation for web apps and custom APIs on Cloudflare Workers.",
  locale: "en",
  github: "https://github.com/andylee830914/openclientcheck",
  socialImageAlt: "OpenClientCheck documentation",
  // Group the guides by the reader’s task.
  sidebar: {
    items: [
      "index",
      { label: "Get started", items: ["quickstart", "concepts", "firebase-app-check-alternative"] },
      { label: "Deploy", items: ["deploy/managed", "deploy/simple", "deploy/admin", "deploy/staging", "deploy/traffic", "deploy/metrics", "deploy/keys", "deploy/updates"] },
      { label: "Integrate", items: ["sdk/web", "sdk/server", "sdk/firebase", "sdk/limited-use", "sdk/providers"] },
      { label: "Reference", items: ["reference/api", "reference/configuration", "security", "privacy", "troubleshooting"] },
    ],
  },
});

export default defineConfig({
  output: "static",
  base,
  trailingSlash: "always",
  // Tailwind v4 via its Vite plugin (the integration Astro recommends for
  // Tailwind v4 — replaces the PostCSS plugin, which doesn't build under
  // Astro 7's Vite 8 bundler).
  vite: {
    plugins: [tailwindcss()],
  },
  // Hover-prefetch link targets so full-page navigations feel instant without
  // a client-side router.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: "hover",
  },
  integrations: [
    {
      name: "openclientcheck-docs-source",
      hooks: {
        "astro:config:setup": () => { syncDocs(); },
        "astro:server:setup": ({ server }) => {
          server.watcher.add(publicDirectories);
          const refresh = (file: string) => { if (isPublicSource(file)) syncDocs(); };
          server.watcher.on("add", refresh);
          server.watcher.on("change", refresh);
          server.watcher.on("unlink", refresh);
        },
      },
    },
    nimbus(nimbusConfig, {
      // Authoring rules are opt-in by design — your repo, your taste. The
      // two below are the load-bearing pair: frontmatter has to validate
      // against the content schema for the page to render properly, and
      // broken internal links are 404s for your readers. Add the others
      // (heading hierarchy, code-block language, style, etc.) when you're
      // ready to enforce them — see `nimbus-docs lint --help`.
      rules: {
        "nimbus/frontmatter-shape": "error",
        "nimbus/internal-link": "error",
      },
      markdown: {
        // Wrap wide tables so they scroll instead of overflowing the page
        // (styled by `.nb-table-scroll` in src/styles/prose.css).
        hastPlugins: [tableScroll()],
        // `## Install {#install}` gives a heading a fixed id. A heading that
        // ends in other `{…}` text, such as `{account_id}` in a .md file, is
        // read as attributes too; remove this to keep it as text.
        features: { headingAttributes: true },
      },
    }),
  ],
});
