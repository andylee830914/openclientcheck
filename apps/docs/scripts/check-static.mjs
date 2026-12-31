import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";

const dist = resolve("dist");
const content = resolve("src/content/docs");
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(resolve(dir, entry.name)) : [resolve(dir, entry.name)],
  );
}
let count = 0;
for (const source of files(content).filter((file) => file.endsWith(".mdx"))) {
  const slug = relative(content, source).replace(/\.mdx$/, "").replace(/^index$/, "");
  for (const format of ["html", "md", "mdx"]) {
    assert.ok(existsSync(resolve(dist, slug, "index." + format)), slug + " " + format);
  }
  count++;
}
for (const file of ["index.html", "404.html", "robots.txt", "sitemap-index.xml", "llms.txt", "llms-full.txt", "pagefind/pagefind.js", "favicon.svg"]) {
  assert.ok(existsSync(resolve(dist, file)), file);
}
assert.ok(!existsSync(resolve(dist, "_worker.js")), "Docs must not contain a runtime Worker");
assert.ok(readFileSync(resolve(dist, "index.html"), "utf8").includes("OpenClientCheck"));
console.log("Verified prerendered HTML, Markdown, MDX, search, sitemap and agent index for " + count + " guides.");
