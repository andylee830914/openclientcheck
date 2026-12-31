import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

export const upstream = "https://github.com/andylee830914/openclientcheck.git";
const upstreamApi =
  "https://api.github.com/repos/andylee830914/openclientcheck";
export const marker = ".openclientcheck/upstream.json";
const shaPattern = /^[a-f0-9]{40}$/;
const releasePattern = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const jsonFiles = new Set([
  "wrangler.json",
  "package.json",
  "package-lock.json",
]);
const missing = Symbol("missing");
const plainObject = (v) =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function protectedPath(file, path) {
  if (file === "wrangler.json") {
    if (
      ["name", "account_id", "routes", "workers_dev", "preview_urls"].includes(
        path[0],
      )
    )
      return true;
    if (path[0] === "vars" && ["ISSUER", "APP_ID", "ORIGINS"].includes(path[1]))
      return true;
  }
  if (file === "package.json" && path.length === 1 && path[0] === "name")
    return true;
  if (
    file === "package-lock.json" &&
    (path.join(".") === "name" || path.join(".") === "packages..name")
  )
    return true;
  return false;
}

// Three-way JSON merge, not an overwrite. Installation-specific identity and
// resource IDs survive; overlapping resource/config changes stop for review.
export function mergeJson(base, target, local, file, path = []) {
  if (protectedPath(file, path)) return local;
  if (isDeepStrictEqual(base, target)) return local;
  if (isDeepStrictEqual(local, target)) return local;
  if (plainObject(base) && plainObject(target) && plainObject(local)) {
    const result = {};
    for (const key of new Set([
      ...Object.keys(base),
      ...Object.keys(target),
      ...Object.keys(local),
    ])) {
      const get = (v) => (Object.hasOwn(v, key) ? v[key] : missing);
      const value = mergeJson(get(base), get(target), get(local), file, [
        ...path,
        key,
      ]);
      if (value !== missing)
        Object.defineProperty(result, key, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
    }
    return result;
  }
  // An upstream resource change cannot silently introduce a placeholder,
  // replace a live binding, or remove an instance's configured resource.
  if (
    file === "wrangler.json" &&
    [
      "d1_databases",
      "kv_namespaces",
      "analytics_engine_datasets",
      "services",
      "ratelimits",
      "r2_buckets",
      "durable_objects",
    ].includes(path[0])
  ) {
    throw Error(
      "Review resource binding change: " + file + ":" + path.join("."),
    );
  }
  if (isDeepStrictEqual(base, local)) return target;
  throw Error(
    "Conflicting installation change: " + file + ":" + path.join("."),
  );
}

export function sourcePaths(path) {
  return (
    path !== marker &&
    !path.startsWith(".github/workflows/") &&
    !/^wrangler\.admin\..*\.local\.json$/.test(path) &&
    !/^wrangler\.admin\.production\.json$/.test(path) &&
    !/^deployments\//.test(path) &&
    (path === ".dev.vars.example" || !/^\.dev\.vars(?:\..*)?$/.test(path)) &&
    (path === ".env.example" || !/^\.env(?:\..*)?$/.test(path)) &&
    path !== "secrets.json" &&
    !path.startsWith(".wrangler/")
  );
}

function run(
  args,
  { cwd = process.cwd(), input, quiet = false, mayFail = false } = {},
) {
  const result = spawnSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["pipe", "pipe", quiet ? "pipe" : "inherit"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.error || result.status !== 0) {
    if (mayFail) return null;
    throw Error(
      "Git operation failed: " +
        args[0] +
        " (review local changes; no push performed)",
    );
  }
  return result.stdout;
}
function objectAt(commit, path, cwd) {
  return run(["show", commit + ":" + path], {
    cwd,
    quiet: true,
    mayFail: true,
  });
}
function blobAt(commit, path, cwd) {
  return (
    run(["rev-parse", "--verify", commit + ":" + path], {
      cwd,
      quiet: true,
      mayFail: true,
    })?.trim() ?? null
  );
}
function fetchCommit(ref, cwd, client = upstream) {
  run(["fetch", "--no-tags", "--depth=1", client, ref], { cwd });
  const sha = run(["rev-parse", "FETCH_HEAD^{commit}"], { cwd }).trim();
  if (!shaPattern.test(sha)) throw Error("Invalid upstream commit");
  return sha;
}
function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}
function releaseVersion(v) {
  if (!releasePattern.test(v)) return null;
  return v.slice(1).split(".").map(Number);
}
function older(target, previous) {
  const a = releaseVersion(target),
    b = releaseVersion(previous);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}
async function releaseInfo(selector) {
  if (selector !== "latest" && !releasePattern.test(selector))
    throw Error("Choose latest or a stable release tag such as v0.8.0");
  const path =
    selector === "latest" ? "/releases/latest" : "/releases/tags/" + selector;
  const r = await fetch(upstreamApi + path, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "OpenClientCheck-updater",
    },
  });
  if (!r.ok)
    throw Error(
      "No published stable release found; use an explicitly reviewed preview commit when necessary",
    );
  const data = await r.json();
  if (data.draft || data.prerelease || !releasePattern.test(data.tag_name))
    throw Error("Only published stable releases are supported");
  return data.tag_name;
}
function validateMarker(value) {
  if (
    value?.schema !== 1 ||
    !shaPattern.test(value.commit || "") ||
    !(value.release === null || releasePattern.test(value.release || ""))
  )
    throw Error(
      "Invalid upstream provenance marker; review it before upgrading",
    );
  return value;
}

export function changesBetween(base, target, cwd) {
  const names = run(
    ["diff", "--name-only", "--no-renames", "-z", base, target],
    { cwd },
  )
    .split("\0")
    .filter(Boolean);
  return names.filter(sourcePaths);
}
export function syncTrees({
  base,
  target,
  release = null,
  cwd = process.cwd(),
}) {
  if (!shaPattern.test(base) || !shaPattern.test(target))
    throw Error("Use full immutable commit IDs");
  if (
    run(["status", "--porcelain", "--untracked-files=normal"], { cwd }).trim()
  )
    throw Error(
      "Working tree is not clean. Commit or stash local changes first.",
    );
  const paths = changesBetween(base, target, cwd);
  const merged = [];
  const patchPaths = [];
  for (const file of paths) {
    if (
      file.includes("\0") ||
      file.startsWith("/") ||
      file.split("/").includes("..")
    )
      throw Error("Invalid upstream path");
    // Cloudflare's source import may omit the example env file? Preserve actual
    // local secrets and only sync explicitly versioned example config.
    if (jsonFiles.has(file)) {
      const a = objectAt(base, file, cwd),
        b = objectAt(target, file, cwd),
        local = objectAt("HEAD", file, cwd);
      if (a === null || b === null || local === null)
        throw Error("Review missing configuration file: " + file);
      const value = mergeJson(
        JSON.parse(a),
        JSON.parse(b),
        JSON.parse(local),
        file,
      );
      merged.push([file, value]);
      continue;
    }
    if (blobAt("HEAD", file, cwd) === blobAt(target, file, cwd)) continue;
    patchPaths.push(file);
  }
  // Validate overlapping settings first, then apply source changes in Git's
  // index. A conflict is reported and never pushed by the workflow.
  if (patchPaths.length) {
    const patch = run(
      [
        "--literal-pathspecs",
        "diff",
        "--binary",
        "--full-index",
        "--no-renames",
        base,
        target,
        "--",
        ...patchPaths,
      ],
      { cwd },
    );
    if (patch)
      run(["apply", "--3way", "--index", "--whitespace=nowarn", "-"], {
        cwd,
        input: patch,
      });
  }
  for (const [file, value] of merged) {
    writeJson(resolve(cwd, file), value);
    run(["add", "--", file], { cwd });
  }
  writeJson(resolve(cwd, marker), { schema: 1, commit: target, release });
  run(["add", "--", marker], { cwd });
  run(["diff", "--cached", "--check"], { cwd });
  return {
    base,
    target,
    release,
    changed: run(["diff", "--cached", "--name-only"], { cwd })
      .trim()
      .split("\n")
      .filter(Boolean),
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      release: { type: "string", default: "latest" },
      "initial-base": { type: "string" },
      "preview-commit": { type: "string" },
      "resolved-commit": { type: "string" },
      "resolved-release": { type: "string" },
      "github-output": { type: "boolean" },
    },
    strict: true,
  });
  const cwd = process.cwd();
  if (run(["status", "--porcelain"], { cwd }).trim())
    throw Error("Working tree is not clean");
  const baseHead = run(["rev-parse", "HEAD"], { cwd }).trim();
  const prior = existsSync(resolve(cwd, marker))
    ? validateMarker(readJson(resolve(cwd, marker)))
    : null;
  if (
    prior &&
    values["initial-base"] &&
    values["initial-base"] !== prior.commit
  )
    throw Error("Initial base does not match recorded upstream provenance");
  let base = prior?.commit || values["initial-base"];
  if (!base) {
    const tag = "v" + readJson(resolve(cwd, "package.json")).version;
    const published = await releaseInfo(tag);
    base = fetchCommit("refs/tags/" + published, cwd);
    // Only infer the baseline when the copied source matches the stable
    // release, excluding Cloudflare's instance-specific modifications.
    const files = run(["ls-tree", "-r", "--name-only", "-z", base], { cwd })
      .split("\0")
      .filter(Boolean);
    const mismatch = files.filter(
      (p) =>
        sourcePaths(p) &&
        !jsonFiles.has(p) &&
        blobAt("HEAD", p, cwd) !== blobAt(base, p, cwd),
    );
    if (mismatch.length)
      throw Error(
        "Source differs from the matching release; provide the exact initial upstream commit",
      );
  } else {
    if (!shaPattern.test(base))
      throw Error("Provide a full initial upstream commit SHA");
    if (fetchCommit(base, cwd) !== base)
      throw Error("Upstream baseline mismatch");
  }
  let target,
    release = null;
  if (values["resolved-commit"]) {
    if (!shaPattern.test(values["resolved-commit"]))
      throw Error("Invalid resolved commit");
    target = fetchCommit(values["resolved-commit"], cwd);
    if (target !== values["resolved-commit"])
      throw Error("Resolved target mismatch");
    release = values["resolved-release"] || null;
    if (release !== null && !releasePattern.test(release))
      throw Error("Invalid resolved release");
  } else if (values["preview-commit"]) {
    if (!shaPattern.test(values["preview-commit"]))
      throw Error("Preview requires a full reviewed commit SHA");
    target = fetchCommit(values["preview-commit"], cwd);
    if (target !== values["preview-commit"])
      throw Error("Preview target mismatch");
  } else {
    release = await releaseInfo(values.release);
    if (prior?.release && older(release, prior.release))
      throw Error("Refusing to downgrade a deployed release");
    target = fetchCommit("refs/tags/" + release, cwd);
  }
  const plan = syncTrees({ base, target, release, cwd });
  console.log(JSON.stringify({ ...plan, baseHead }, null, 2));
  if (values["github-output"]) {
    const path = process.env.GITHUB_OUTPUT;
    if (!path) throw Error("GITHUB_OUTPUT is unavailable");
    writeFileSync(
      path,
      "target=" +
        target +
        "\nbase=" +
        base +
        "\nrelease=" +
        (release || "") +
        "\nhead=" +
        baseHead +
        "\nchanged=" +
        (plan.changed.length > 0) +
        "\n",
      { flag: "a" },
    );
  }
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  try {
    await main();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
