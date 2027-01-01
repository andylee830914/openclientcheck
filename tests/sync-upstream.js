import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import {
  mergeJson,
  sourcePaths,
  syncTrees,
  marker,
} from "../scripts/sync-upstream.js";

const fixture = {
  name: "openclientcheck",
  workers_dev: true,
  vars: {
    ISSUER: "https://replace.example",
    APP_ID: "demo-web",
    ORIGINS: "https://replace.example",
  },
  d1_databases: [
    { binding: "DB", database_name: "app-db", database_id: "placeholder" },
  ],
  assets: { run_worker_first: ["/exchange"] },
};
const deployment = {
  ...structuredClone(fixture),
  name: "connyaku",
  workers_dev: false,
  routes: [{ pattern: "check.example", custom_domain: true }],
  vars: {
    ISSUER: "https://check.example",
    APP_ID: "viewer",
    ORIGINS: "https://viewer.example",
  },
  d1_databases: [
    { binding: "DB", database_name: "my-db", database_id: "real-id" },
  ],
  kv_namespaces: [{ binding: "SETTINGS", id: "real-kv" }],
};

test("configuration merge preserves names, domains, vars and deployed resource bindings", () => {
  const target = {
    ...structuredClone(fixture),
    assets: { run_worker_first: true },
    compatibility_date: "2026-12-01",
  };
  assert.deepEqual(mergeJson(fixture, target, deployment, "wrangler.json"), {
    ...deployment,
    assets: target.assets,
    compatibility_date: target.compatibility_date,
  });
  assert.throws(
    () =>
      mergeJson(
        fixture,
        {
          ...fixture,
          d1_databases: [
            ...fixture.d1_databases,
            { binding: "KEY_DB", database_id: "placeholder" },
          ],
        },
        deployment,
        "wrangler.json",
      ),
    /Review resource binding change/,
  );
  assert.throws(
    () =>
      mergeJson(
        { a: { x: 1 } },
        { a: { x: 2 } },
        { a: { x: 3 } },
        "wrangler.json",
      ),
    /Conflicting installation change/,
  );
  assert.deepEqual(
    mergeJson(
      { name: "openclientcheck", version: "0.7.0" },
      { name: "new-upstream-name", version: "0.8.0" },
      { name: "custom-install", version: "0.7.0" },
      "package.json",
    ),
    { name: "custom-install", version: "0.8.0" },
  );
});
test("local credentials and workflows are not synchronized", () => {
  for (const p of [
    ".github/workflows/deploy.yml",
    ".env",
    ".dev.vars",
    "secrets.json",
    marker,
    "wrangler.admin.production.json",
    "deployments/admin/wrangler.json",
    "wrangler.admin.my-worker.local.json",
  ])
    assert.equal(sourcePaths(p), false, p);
  for (const p of [
    ".dev.vars.example",
    "package.json",
    "scripts/new.js",
    "deploy/migrations/keys/0002.sql",
  ])
    assert.equal(sourcePaths(p), true, p);
});
test("independent deploy-button repo receives new code without replacing installation settings", (t) => {
  const root = mkdtempSync(join(tmpdir(), "occ-upgrade-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "upstream"),
    local = join(root, "installation");
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  function repo(dir) {
    mkdirSync(dir);
    git(dir, "init", "-b", "main");
    git(dir, "config", "user.name", "Fixture");
    git(dir, "config", "user.email", "fixture@example.com");
  }
  const write = (dir, p, v) => {
    const f = join(dir, p);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(
      f,
      typeof v === "string" ? v : JSON.stringify(v, null, 2) + "\n",
    );
  };
  const commit = (dir, title) => {
    git(dir, "add", ".");
    git(dir, "commit", "-m", title);
    return git(dir, "rev-parse", "HEAD");
  };
  repo(source);
  repo(local);
  write(source, "wrangler.json", fixture);
  write(source, "package.json", {
    name: "openclientcheck",
    version: "0.7.0",
    scripts: { test: "node --test" },
  });
  write(source, "src/worker.js", "line one\nline two\n");
  write(source, ".github/workflows/deploy.yml", "old workflow\n");
  const base = commit(source, "base");
  write(local, "wrangler.json", deployment);
  write(local, "package.json", {
    name: "connyaku",
    version: "0.7.0",
    scripts: { test: "node --test" },
  });
  write(local, "src/worker.js", "line one\nline two\n");
  write(local, ".github/workflows/deploy.yml", "installation workflow\n");
  write(local, "deployments/admin/wrangler.json", { name: "custom-admin" });
  write(local, "scripts/new.js", "already installed\n");
  commit(local, "source repo import");
  write(source, "wrangler.json", {
    ...fixture,
    assets: { run_worker_first: true },
  });
  write(source, "package.json", {
    name: "openclientcheck",
    version: "0.8.0",
    scripts: { test: "node --test", check: "node check.js" },
  });
  write(source, "src/worker.js", "line one\nline three\n");
  write(source, ".github/workflows/deploy.yml", "new upstream workflow\n");
  write(source, "scripts/new.js", "already installed\n");
  write(source, "deploy/migrations/registry/0005.sql", "SELECT 1;\n");
  const target = commit(source, "target");
  git(local, "fetch", source, "main");
  const plan = syncTrees({ base, target, release: "v0.8.0", cwd: local });
  assert.ok(plan.changed.includes("deploy/migrations/registry/0005.sql"));
  assert.deepEqual(
    JSON.parse(readFileSync(join(local, "wrangler.json"), "utf8")),
    { ...deployment, assets: { run_worker_first: true } },
  );
  assert.equal(
    JSON.parse(readFileSync(join(local, "package.json"), "utf8")).name,
    "connyaku",
  );
  assert.equal(
    JSON.parse(readFileSync(join(local, "package.json"), "utf8")).version,
    "0.8.0",
  );
  assert.equal(
    readFileSync(join(local, ".github/workflows/deploy.yml"), "utf8"),
    "installation workflow\n",
  );
  assert.equal(
    readFileSync(join(local, "src/worker.js"), "utf8"),
    "line one\nline three\n",
  );
  assert.equal(
    JSON.parse(readFileSync(join(local, marker), "utf8")).commit,
    target,
  );
  git(local, "commit", "-m", "upgrade");
  assert.deepEqual(
    syncTrees({ base: target, target, release: "v0.8.0", cwd: local }).changed,
    [],
  );
});
