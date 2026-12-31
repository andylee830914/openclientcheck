import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createAdminConfig } from "../scripts/admin-install.js";
import { stagingPlan } from "../scripts/staging-plan.js";

const root = resolve(import.meta.dirname, "..");
function readConfig(path) {
  return JSON.parse(readFileSync(resolve(root, path), "utf8"));
}
function checkPaths(file, config) {
  const directory = dirname(resolve(root, file));
  assert.ok(existsSync(resolve(directory, config.main)), config.main);
  for (const database of config.d1_databases ?? []) {
    assert.ok(database.migrations_dir, "Migration location must be explicit");
    assert.ok(existsSync(resolve(directory, database.migrations_dir)));
  }
}
test("every deployment entrypoint and migration directory resolves from its config", () => {
  const manual = readdirSync(resolve(root, "deploy")).filter((name) =>
    /^wrangler\..*\.json$/.test(name),
  );
  for (const file of [
    "wrangler.json",
    ...manual.map((name) => "deploy/" + name),
  ]) {
    const config = readConfig(file);
    checkPaths(file, config);
    const expected =
      config.assets.binding === "UI"
        ? resolve(root, "apps/admin/dist")
        : resolve(root, "apps/issuer/public");
    assert.equal(
      resolve(root, dirname(file), config.assets.directory),
      expected,
    );
  }
  assert.deepEqual(readdirSync(resolve(root, "deploy/migrations/registry")), [
    "0001_apps.sql",
    "0002_policies.sql",
    "0003_installation.sql",
    "0004_traffic_profiles.sql",
  ]);
  assert.deepEqual(readdirSync(resolve(root, "deploy/migrations/keys")), [
    "0001_ring.sql",
    "0002_initialization_guard.sql",
  ]);
});
test("generated Admin and staging paths target only their designated apps", () => {
  const plan = stagingPlan({
    accountId: "a".repeat(32),
    subdomain: "fixture",
    label: "layout",
    mode: "managed",
    dbId: "11111111-1111-4111-8111-111111111111",
    accessIssuer: "https://fixture.cloudflareaccess.com",
    accessAud: "b".repeat(64),
  });
  checkPaths(plan.dir + "/wrangler.json", plan.config);
  checkPaths(plan.dir + "/wrangler.admin.json", plan.adminConfig);
  const admin = createAdminConfig(plan.config);
  checkPaths("wrangler.admin.local.json", admin);
});
