import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { sources } from "./sync-docs.mjs";

const dist = resolve("dist");
const documents = sources();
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
  const page = "/" + relative(dist, file).replace(/index\.html$/, "");
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/<a\b[^>]*?\bhref="([^"]+)"/g)) {
    const href = match[1].replaceAll("&amp;", "&");
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) continue;
    const path = decodeURIComponent(new URL(href, "https://preview.invalid" + page).pathname);
    const target = resolve(dist, "." + path);
    const exists = (existsSync(target) && statSync(target).isFile()) ||
      existsSync(resolve(target, "index.html"));
    assert.ok(exists, "Broken website link: " + page + " → " + href);
  }
}
for (const file of ["index.html", "404.html", "robots.txt", "sitemap-index.xml", "llms.txt", "llms-full.txt", "pagefind/pagefind.js", "favicon.svg"]) {
  assert.ok(existsSync(resolve(dist, file)), file);
}
assert.ok(!existsSync(resolve(dist, "_worker.js")), "Docs must not contain a runtime Worker");
assert.ok(readFileSync(resolve(dist, "index.html"), "utf8").includes("OpenClientCheck"));
assert.ok(!readFileSync(resolve(dist, "llms-full.txt"), "utf8").includes("AI-friendly OpenClientCheck · proposal"), "Maintainer proposal must not be published");
console.log("Verified prerendered HTML, internal links, Markdown, MDX, search, sitemap and agent index for " + documents.length + " canonical guides.");
