import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const names = ["web", "server", "firebase", "hono"];
const expectedInternal = {
  web: {},
  server: {},
  firebase: { "@openclientcheck/web": true },
  hono: { "@openclientcheck/server": true },
};
const rootManifest = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
const args = process.argv.slice(2);
let version = rootManifest.version;
let output;
for (let i = 0; i < args.length; i++) {
  const flag = args[i];
  const value = args[++i];
  if (!value || value.startsWith("--"))
    throw Error("Missing value for " + flag);
  if (flag === "--version") version = value;
  else if (flag === "--output") output = resolve(value);
  else throw Error("Unknown option: " + flag);
}
assert.match(
  version,
  /^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$/,
  "A stable SDK version is required",
);
assert.equal(rootManifest.version, version);
assert.equal(rootManifest.private, true, "Keep the workspace root private");

const temporary = mkdtempSync(join(tmpdir(), "occ-sdk-"));
const archives = output || join(temporary, "archives");
const consumer = join(temporary, "consumer");
const npm = process.env.npm_execpath;
function runNpm(argv, cwd, opts = {}) {
  return execFileSync(
    npm ? process.execPath : "npm",
    npm ? [npm, ...argv] : argv,
    { cwd, encoding: "utf8", ...opts },
  );
}
function manifest(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

try {
  mkdirSync(archives, { recursive: true });
  assert.equal(
    readdirSync(archives).length,
    0,
    "Archive output directory must be empty",
  );
  mkdirSync(consumer);
  const packed = [];
  for (const name of names) {
    const packageDir = join(root, "packages", name);
    const pkg = manifest(join(packageDir, "package.json"));
    assert.equal(pkg.name, "@openclientcheck/" + name);
    assert.equal(pkg.version, version);
    assert.notEqual(pkg.private, true);
    assert.equal(pkg.publishConfig?.access, "public");
    assert.equal(pkg.publishConfig?.registry, "https://registry.npmjs.org/");
    assert.equal(pkg.license, "Apache-2.0");
    assert.equal(pkg.homepage, "https://openclientcheck.andylee.tw/");
    for (const keyword of ["firebase-app-check", "client-attestation", "turnstile", "api-security"]) {
      assert.ok(pkg.keywords?.includes(keyword), `Missing search keyword: ${pkg.name} / ${keyword}`);
    }
    assert.equal(pkg.exports["."].import, "./index.js");
    assert.equal(pkg.exports["."].types, "./index.d.ts");
    assert(
      !pkg.files.some((f) => /[*?]/.test(f)),
      "Explicit package files only",
    );
    const internal = Object.entries(pkg.dependencies || {}).filter(([key]) =>
      key.startsWith("@openclientcheck/"),
    );
    assert.deepEqual(
      internal.map(([key]) => key).sort(),
      Object.keys(expectedInternal[name]).sort(),
    );
    for (const [, range] of internal) assert.equal(range, version);
    const [result] = JSON.parse(
      runNpm(
        [
          "pack",
          "--json",
          "--ignore-scripts",
          "--pack-destination",
          archives,
          "--workspaces=false",
        ],
        packageDir,
      ),
    );
    assert.equal(result.name, pkg.name);
    assert.equal(result.version, version);
    assert.deepEqual(
      result.files.map((file) => file.path).sort(),
      [...pkg.files, "package.json"].sort(),
    );
    const archive = join(archives, result.filename);
    const content = JSON.parse(
      execFileSync("tar", ["-xOf", archive, "package/package.json"], {
        encoding: "utf8",
      }),
    );
    assert.equal(content.version, version);
    assert.equal(content.name, pkg.name);
    assert.notEqual(content.private, true);
    assert.equal(content.publishConfig.access, "public");
    packed.push(archive);
    console.log(
      pkg.name +
        "@" +
        version +
        " — " +
        result.files.length +
        " files, " +
        result.size +
        " bytes",
    );
  }
  // This consumer has no workspace links; npm resolves the exact packed artifacts.
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  runNpm(
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...packed,
      "firebase@" + rootManifest.devDependencies.firebase,
      "hono@" + rootManifest.devDependencies.hono,
    ],
    consumer,
    { stdio: "inherit" },
  );
  writeFileSync(
    join(consumer, "smoke.mjs"),
    `
import assert from "node:assert/strict";
import { createClientCheck } from "@openclientcheck/web";
import { createRequestVerifier } from "@openclientcheck/server";
import { OpenClientCheckProvider } from "@openclientcheck/firebase";
import { openClientCheck } from "@openclientcheck/hono";
for (const value of [createClientCheck, createRequestVerifier, OpenClientCheckProvider, openClientCheck]) assert.equal(typeof value, "function");
console.log("All four packed SDKs imported successfully in a standalone consumer.");
`,
  );
  execFileSync(process.execPath, ["smoke.mjs"], {
    cwd: consumer,
    stdio: "inherit",
  });
  if (output) console.log("Verified archives: " + archives);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
