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
assert.ok(readFileSync(resolve(dist, "index.html"), "utf8").includes("OpenClientCheck"));
assert.ok(!readFileSync(resolve(dist, "llms-full.txt"), "utf8").includes("AI-friendly OpenClientCheck · proposal"), "Maintainer proposal must not be published");
console.log("Verified prerendered HTML, internal links and assets, Markdown, MDX, search, sitemap and agent index for " + documents.length + " canonical guides.");
