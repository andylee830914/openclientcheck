import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deploymentArgs } from "../scripts/deploy.js";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("Workers Builds deploys through existing secrets without a local secret file", () => {
  assert.deepEqual(deploymentArgs({ WORKERS_CI: "1" }, ["--dry-run"]), [
    "deploy",
    "--dry-run",
  ]);
  assert.throws(() =>
    deploymentArgs({ WORKERS_CI: "1" }, ["--secrets-file", "file.json"]),
  );
  assert.throws(() =>
    deploymentArgs({ WORKERS_CI: "1" }, ["--secrets-file=file.json"]),
  );
  assert.deepEqual(
    deploymentArgs({}, ["--dry-run", "-c", "wrangler.metrics.json"]),
    [
      "deploy",
      "--secrets-file",
      "secrets.json",
      "--dry-run",
      "-c",
      "wrangler.metrics.json",
    ],
  );
});
test("Deploy button describes all required bindings and does not create a database or admin", () => {
  const configuration = JSON.parse(read("wrangler.json"));
  const pkg = JSON.parse(read("package.json"));
  const examples = Object.fromEntries(
    read(".dev.vars.example")
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.split("=")),
  );
  assert.deepEqual(Object.keys(examples).sort(), [
    "APP_ID",
    "ISSUER",
    "ORIGINS",
    "SIGNING_KEY",
    "SITE_KEY",
    "TURNSTILE_SECRET",
  ]);
  assert.deepEqual(
    Object.keys(pkg.cloudflare.bindings).sort(),
    Object.keys(examples).sort(),
  );
  assert.equal(examples.SIGNING_KEY, "REPLACE");
  assert.equal(examples.TURNSTILE_SECRET, "REPLACE");
  assert.equal(configuration.preview_urls, false);
  assert.equal(configuration.observability.enabled, false);
  assert.equal(configuration.d1_databases, undefined);
  assert.equal(configuration.analytics_engine_datasets, undefined);
  assert.equal(configuration.routes, undefined);
  assert.match(
    read("README.md"),
    /deploy\.workers\.cloudflare\.com\/\?url=https%3A%2F%2Fgithub\.com%2Fandylee830914%2Fedgecheck/,
  );
});
