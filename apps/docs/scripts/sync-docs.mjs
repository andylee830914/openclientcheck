import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const sourceRoot = resolve(appRoot, "../../docs");
export const publicDirectories = ["guides", "reference"].map((dir) => join(sourceRoot, dir));
const generated = resolve(appRoot, ".generated-docs");

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw Error("Symlinks are not supported in public docs: " + file);
    return entry.isDirectory() ? listFiles(file) : [file];
  });
}

export function sources() {
  const files = publicDirectories.flatMap(listFiles).filter((file) => file.endsWith(".md"));
  const slugs = new Set();
  return files.map((file) => {
    const text = readFileSync(file, "utf8");
    const meta = text.match(/^---\n([\s\S]*?)\n---\n/);
    const raw = meta?.[1].match(/^slug:\s*"([^"]+)"\s*$/m)?.[1];
    if (!raw || !/^[a-z0-9]+(?:[-a-z0-9]*[a-z0-9])?(?:\/[a-z0-9]+(?:[-a-z0-9]*[a-z0-9])?)*$/.test(raw) || slugs.has(raw)) {
      throw Error("Missing, invalid or duplicate public slug: " + relative(sourceRoot, file));
    }
    slugs.add(raw);
    return { file, slug: raw, text };
  });
}

function route(slug) {
  return slug === "index" ? "/" : "/" + slug + "/";
}

// GitHub's relative Markdown links are the authored links. Adapt only links in
// prose to the stable website slug; never rewrite code fences or external URLs.
function renderSource(source, byPath) {
  let fence;
  return source.text.split("\n").map((line) => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (fence === marker[1][0]) fence = undefined;
      return line;
    }
    if (fence) return line;
    return line.replace(/(!?)\[([^\]\n]+)\]\(([^\s)]+)(?:\s+"([^"]*)")?\)/g,
      (whole, image, label, url, title) => {
        if (image || url.startsWith("#") || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) return whole;
        const [path, anchor = ""] = url.split("#", 2);
        if (isAbsolute(path)) throw Error("Use relative links in " + relative(sourceRoot, source.file) + ": " + url);
        const target = byPath.get(resolve(dirname(source.file), decodeURIComponent(path)));
        if (!target) throw Error("Link to an unpublished or missing document in " + relative(sourceRoot, source.file) + ": " + url);
        return "[" + label + "](" + route(target.slug) + (anchor ? "#" + anchor : "") + (title ? ' "' + title + '"' : "") + ")";
      });
  }).join("\n");
}

export function syncDocs() {
  const documents = sources();
  const byPath = new Map(documents.map((source) => [source.file, source]));
  const expected = new Set();
  for (const source of documents) {
    const dest = join(generated, source.slug + ".mdx");
    expected.add(dest);
    const next = renderSource(source, byPath);
    if (!existsSync(dest) || readFileSync(dest, "utf8") !== next) {
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, next, "utf8");
    }
  }
  if (existsSync(generated)) {
    for (const file of listFiles(generated)) {
      if (!expected.has(file)) rmSync(file);
    }
  }
  return documents;
}

export function isPublicSource(file) {
  return publicDirectories.some((dir) => resolve(file).startsWith(dir + sep)) && file.endsWith(".md");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log("Prepared " + syncDocs().length + " public documentation pages.");
}
