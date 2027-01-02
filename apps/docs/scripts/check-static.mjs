import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { sources } from "./sync-docs.mjs";

const dist = resolve("dist");
const documents = sources();
const site = new URL(process.env.DOCS_SITE_URL || "http://localhost:4321");
const base = site.pathname.replace(/\/+$/, "");
const siteRoot = site.origin + base + "/";
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}
const expected = new Set();
for (const { slug } of documents) {
  const path = slug === "index" ? "" : slug;
  expected.add(join(path, "index.html"));
  for (const format of ["html", "md", "mdx"]) {
    assert.ok(existsSync(resolve(dist, path, "index." + format)), slug + " " + format);
  }
}
expected.add("404.html");
const html = files(dist).filter((file) => file.endsWith(".html"));
assert.deepEqual(new Set(html.map((file) => relative(dist, file))), expected,
  "Only authored public guides, reference and 404 may be published");
for (const file of html) {
  const page = base + "/" + relative(dist, file).replace(/index\.html$/, "");
  const text = readFileSync(file, "utf8");
  // A noindex 404 has a synthetic canonical route rather than a document.
  const markup = file.endsWith("/404.html")
    ? text.replace(/<link rel="canonical"[^>]*>/g, "")
    : text;
  const links = [...markup.matchAll(/<(?:a|link|script|img)\b[^>]*?\b(?:href|src)="([^"]+)"/g),
    ...markup.matchAll(/<meta property="og:image" content="([^"]+)"/g)];
  for (const match of links) {
    const href = match[1].replaceAll("&amp;", "&");
    if (href.startsWith("#")) continue;
    const url = new URL(href, site.origin + page);
    if (url.origin !== site.origin) continue;
    const path = decodeURIComponent(url.pathname);
    assert.ok(!base || path.startsWith(base + "/"), "Link escapes site base: " + page + " → " + href);
    const target = resolve(dist, "." + path.slice(base.length));
    const exists = (existsSync(target) && statSync(target).isFile()) ||
      existsSync(resolve(target, "index.html"));
    assert.ok(exists, "Broken website link or asset: " + page + " → " + href);
  }
}
for (const file of files(dist).filter((file) => /(?:\.xml|llms(?:-full)?\.txt)$/.test(file))) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/https?:\/\/[^\s<>)"']+/g)) {
    if (!match[0].startsWith(site.origin + "/")) continue;
    const url = new URL(match[0]);
    assert.ok(url.href.startsWith(siteRoot), "Metadata link escapes site base: " + url.href);
  }
}
assert.ok(readFileSync(resolve(dist, "sitemap-index.xml"), "utf8").includes(siteRoot));
assert.ok(readFileSync(resolve(dist, "llms.txt"), "utf8").includes(siteRoot + "index.md"));
for (const file of ["index.html", "404.html", ".nojekyll", "robots.txt", "sitemap-index.xml", "llms.txt", "llms-full.txt", "pagefind/pagefind.js", "favicon.svg"]) {
  assert.ok(existsSync(resolve(dist, file)), file);
}
assert.ok(!existsSync(resolve(dist, "_worker.js")), "Docs must not contain a runtime Worker");
const homepage = readFileSync(resolve(dist, "index.html"), "utf8");
const seoTitle = "Open-source Firebase App Check Alternative | OpenClientCheck";
const seoDescription = "Open-source, self-hosted Firebase App Check alternative for web apps and APIs, powered by Cloudflare Workers and Turnstile, with optional post-quantum ML-DSA signing.";
assert.equal([...homepage.matchAll(/<title>([^<]*)<\/title>/g)].length, 1);
assert.ok(homepage.includes(`<title>${seoTitle}</title>`));
for (const [tag, attr, value] of [
  ["name", "description", seoDescription],
  ["property", "og:title", seoTitle],
  ["property", "og:description", seoDescription],
  ["name", "twitter:title", seoTitle],
  ["name", "twitter:description", seoDescription],
]) {
  assert.ok(homepage.includes(`<meta ${tag}="${attr}" content="${value}"`), attr);
}
assert.match(homepage, /<h1\b[^>]*>OpenClientCheck<\/h1>/);
assert.ok(homepage.includes("An open-source Firebase App Check alternative, built on Cloudflare Workers."));
assert.ok(homepage.includes("firebase-app-check-alternative/"), "Homepage must link to the comparison page");
const comparison = readFileSync(resolve(dist, "firebase-app-check-alternative/index.html"), "utf8");
assert.match(comparison, /<title>Firebase App Check vs OpenClientCheck: Self-hosted alternative \| OpenClientCheck<\/title>/);
assert.ok(comparison.includes("Cloudflare Turnstile") && comparison.includes("Firebase services") && comparison.includes("Not currently supported"));
assert.ok(readFileSync(resolve(dist, "sitemap-0.xml"), "utf8").includes(siteRoot + "firebase-app-check-alternative/"));
assert.ok(homepage.includes("Post-quantum signing"));
assert.ok(homepage.includes("data-occ-live-demo"), "Homepage must contain the embedded demo");
assert.ok(homepage.includes("data-signature-algorithm") && homepage.includes("data-signature-size") && homepage.includes("Post-quantum"), "Verified token signature details must be present in the demo markup");
assert.ok(!homepage.match(/<iframe\b[^>]*openclientcheck-demo/), "Demo must use the native SDK, not an iframe");
assert.ok(homepage.includes("https://openclientcheck-demo.andylee.tw/"), "Standalone fallback must be available");
for (const name of ["web", "server", "firebase", "hono"]) {
  assert.ok(homepage.includes(`https://www.npmjs.com/package/@openclientcheck/${name}`), `Missing public npm link: ${name}`);
}
const quickstartMarkdown = readFileSync(resolve(dist, "quickstart/index.md"), "utf8");
for (const name of ["web", "server", "firebase", "hono"]) {
  assert.ok(quickstartMarkdown.includes(`npm install @openclientcheck/${name}`), `Missing registry install command: ${name}`);
}
assert.ok(!quickstartMarkdown.includes("After the first public npm release"), "Quickstart must reflect the public release");
const firebasePage = readFileSync(resolve(dist, "sdk/firebase/index.html"), "utf8");
assert.ok(firebasePage.includes("<title>Firebase App Check adapter | OpenClientCheck</title>"));
assert.ok(!readFileSync(resolve(dist, "llms-full.txt"), "utf8").includes("AI-friendly OpenClientCheck · proposal"), "Maintainer proposal must not be published");
console.log("Verified prerendered HTML, internal links and assets, Markdown, MDX, search, sitemap and agent index for " + documents.length + " canonical guides.");
