import { allowLimits } from "./helpers/limit-fixture.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK } from "jose";
import { deploymentPlan, initialAppSql } from "../scripts/deploy.js";
import install, {
  managedInstallEnv,
} from "../apps/issuer/src/install-worker.js";
import { command } from "../apps/issuer/src/ring.js";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const template = JSON.parse(read("wrangler.json"));
const issuer = "https://openclientcheck-test.example.workers.dev";
const origin = "https://viewer.example";
function provisioned() {
  const config = structuredClone(template);
  config.name = "openclientcheck-test";
  config.d1_databases[0].database_id = "12345678-1234-1234-1234-123456789abc";
  config.d1_databases[1].database_id = "12345678-1234-1234-1234-123456789abd";
  config.vars = {
    ISSUER: issuer,
    APP_ID: "viewer",
    ORIGINS: issuer + "," + origin,
  };
  return config;
}
function database() {
  const db = new DatabaseSync(":memory:");
  for (const migration of [
    "0001_apps.sql",
    "0002_policies.sql",
    "0003_installation.sql",
    "0004_traffic_profiles.sql",
  ]) {
    db.exec(read("deploy/migrations/registry/" + migration));
  }
  return db;
}

test("Cloudflare build validates then migrates, enrolls and deploys using the new DB binding", () => {
  const env = { WORKERS_CI: "1" };
  assert.deepEqual(deploymentPlan(env, ["--dry-run"]), [
    ["deploy", "--dry-run", "-c", "wrangler.json"],
  ]);
  assert.throws(() => deploymentPlan(env, ["--secrets-file", "file.json"]));
  assert.throws(() =>
    deploymentPlan(env, ["-c", "deploy/wrangler.simple.json"]),
  );
  assert.throws(() => deploymentPlan(env, [], template), /provision/);
  const config = provisioned();
  const plan = deploymentPlan(env, [], config);
  assert.deepEqual(plan[0], [
    "d1",
    "migrations",
    "apply",
    "DB",
    "--remote",
    "-c",
    "wrangler.json",
  ]);
  assert.deepEqual(plan[1], [
    "d1",
    "migrations",
    "apply",
    "KEY_DB",
    "--remote",
    "-c",
    "wrangler.json",
  ]);
  assert.deepEqual(plan[2], [
    "d1",
    "execute",
    "DB",
    "--remote",
    "--command",
    initialAppSql(config),
    "-c",
    "wrangler.json",
  ]);
  assert.deepEqual(plan[3], ["deploy", "-c", "wrangler.json"]);
  const legacy = structuredClone(config);
  legacy.main = "apps/issuer/src/install-worker.js";
  legacy.d1_databases.pop();
  assert.equal(deploymentPlan(env, [], legacy).length, 3);
  for (const invalid of [
    { database_id: config.d1_databases[0].database_id },
    { database_id: "00000000-0000-0000-0000-000000000000" },
    { database_name: config.d1_databases[0].database_name },
    { migrations_dir: "deploy/migrations/registry" },
  ]) {
    const bad = structuredClone(config);
    Object.assign(bad.d1_databases[1], invalid);
    assert.throws(() => deploymentPlan(env, [], bad), /separate dedicated key/);
  }
  assert.throws(() => deploymentPlan({}, []), /deploy:simple/);
  assert.deepEqual(
    deploymentPlan({}, ["-c", "deploy/wrangler.simple.json", "--dry-run"]),
    [
      [
        "deploy",
        "--secrets-file",
        "secrets.json",
        "-c",
        "deploy/wrangler.simple.json",
        "--dry-run",
      ],
    ],
  );
  assert.deepEqual(
    deploymentPlan({}, ["--dry-run", "-c", "deploy/wrangler.metrics.json"]),
    [
      [
        "deploy",
        "--secrets-file",
        "secrets.json",
        "--dry-run",
        "-c",
        "deploy/wrangler.metrics.json",
      ],
    ],
  );
});

test("initial enrollment is atomic, idempotent and never overwrites an edited or removed app", () => {
  const db = database();
  const sql = initialAppSql(provisioned());
  db.exec(sql);
  let app = db.prepare("SELECT * FROM apps").get();
  assert.equal(app.id, "viewer");
  assert.equal(app.origins, issuer + "," + origin);
  assert.equal(app.enabled, 1);
  assert.equal(app.debug, 0);
  assert.equal(app.mode, "enforce");
  assert.equal(app.ttl, 1800);
  assert.equal(app.rate_profile, "standard");
  assert.match(app.metric_key, /^[a-f0-9]{24}$/);
  db.exec(
    "UPDATE apps SET enabled=0, origins='https://edited.example',revision=3 WHERE id='viewer'",
  );
  db.exec(sql);
  app = db.prepare("SELECT * FROM apps").get();
  assert.equal(app.enabled, 0);
  assert.equal(app.origins, "https://edited.example");
  assert.equal(app.revision, 3);
  db.exec("DELETE FROM apps");
  db.exec(sql);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM apps").get().n, 0);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM openclientcheck_installation").get()
      .n,
    1,
  );
  db.close();
});

test("new install refuses nonempty arbitrary databases and invalid config", () => {
  const db = database();
  db.exec(
    "INSERT INTO apps(id,origins,enabled,debug) VALUES('existing','https://example.com',1,0)",
  );
  assert.throws(
    () => db.exec(initialAppSql(provisioned())),
    /empty OpenClientCheck database/,
  );
  assert.equal(db.prepare("SELECT id FROM apps").get().id, "existing");
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM openclientcheck_installation").get()
      .n,
    0,
  );
  for (const patch of [
    { ISSUER: "https://wrong.example.workers.dev" },
    { ISSUER: "https://openclientcheck-test.workers.dev" },
    { ORIGINS: "https://viewer.example/path" },
    { ORIGINS: "*" },
    { APP_ID: "viewer'); DROP TABLE apps;--" },
  ]) {
    const config = provisioned();
    Object.assign(config.vars, patch);
    assert.throws(() => initialAppSql(config));
  }
  db.close();
});

test("managed button binds the first app widget, explicit credentials override, ingress limits before DB", async () => {
  const db = database();
  db.exec(initialAppSql(provisioned()));
  let reads = 0;
  const env = {
    ...provisioned().vars,
    DB: {
      prepare(sql) {
        reads++;
        return {
          bind: (...values) => ({
            first: () => db.prepare(sql).get(...values),
          }),
        };
      },
    },
    SITE_KEY: "public-site-key",
    TURNSTILE_SECRET: "private-turnstile-key",
    SIGNING_KEY: JSON.stringify(
      await exportJWK(
        (await generateKeyPair("ES256", { extractable: true })).privateKey,
      ),
    ),
    ...allowLimits(),
    LIMIT_INGRESS: {
      limit: async ({ key }) => {
        assert.equal(key, issuer + ":unknown");
        return { success: false };
      },
    },
  };
  const request = () =>
    new Request(issuer + "/config", { headers: { Origin: origin } });
  let res = await install.fetch(request(), env);
  assert.equal(res.status, 429);
  assert.equal(reads, 0);
  res = await install.fetch(request(), { ...env, LIMIT_INGRESS: undefined });
  assert.equal(res.status, 503);
  assert.equal(reads, 0);
  env.LIMIT_INGRESS = { limit: async () => ({ success: true }) };
  res = await install.fetch(request(), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.siteKey, env.SITE_KEY);
  assert.equal(body.appId, "viewer");
  // Exercise the actual signing and verification path with only Siteverify
  // mocked; no Cloudflare account or real Turnstile key is used here.
  const savedFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(
        url,
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      );
      assert.equal(JSON.parse(options.body).secret, env.TURNSTILE_SECRET);
      return Response.json({
        success: true,
        hostname: "viewer.example",
        action: "openclientcheck",
      });
    };
    env.LIMIT_STANDARD_IP = {
      limit: async ({ key }) => {
        assert.equal(key, issuer + ":viewer:unknown");
        return { success: true };
      },
    };
    const exchange = await install.fetch(
      new Request(issuer + "/exchange", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ appId: "viewer", response: "mock-proof" }),
      }),
      env,
    );
    assert.equal(exchange.status, 200);
    const { token } = await exchange.json();
    assert.ok(token);
    const checked = await install.fetch(
      new Request(issuer + "/protected", {
        headers: { Origin: origin, "X-App-Check": token },
      }),
      env,
    );
    assert.equal(checked.status, 200);
    assert.equal((await checked.json()).verified, true);
  } finally {
    globalThis.fetch = savedFetch;
  }
  assert.ok(!JSON.stringify(body).includes(env.TURNSTILE_SECRET));
  res = await install.fetch(request(), { ...env, APP_CREDENTIALS: "{}" });
  assert.equal(res.status, 503);
  res = await install.fetch(request(), {
    ...env,
    APP_CREDENTIALS: JSON.stringify({
      viewer: { siteKey: "override", secret: "override-secret" },
    }),
  });
  assert.equal((await res.json()).siteKey, "override");
  res = await install.fetch(
    new Request(issuer + "/config?appId=another", {
      headers: { Origin: origin },
    }),
    env,
  );
  assert.equal(res.status, 403);
  db.exec("UPDATE apps SET enabled=0 WHERE id='viewer'");
  res = await install.fetch(request(), env);
  assert.equal(res.status, 403);
  db.close();
});

test("Deploy button provisions separate registry and key databases and does not request a signing key", () => {
  const pkg = JSON.parse(read("package.json"));
  const examples = Object.fromEntries(
    read(".dev.vars.example")
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.split("=")),
  );
  assert.deepEqual(Object.keys(examples).sort(), [
    "KEY_WRAP_SECRET",
    "SITE_KEY",
    "TURNSTILE_SECRET",
  ]);
  assert.deepEqual(Object.keys(template.vars).sort(), [
    "APP_ID",
    "ISSUER",
    "ORIGINS",
  ]);
  assert.deepEqual(
    Object.keys(pkg.cloudflare.bindings).sort(),
    [
      ...Object.keys(examples),
      ...Object.keys(template.vars),
      "DB",
      "KEY_DB",
    ].sort(),
  );
  assert.equal(examples.KEY_WRAP_SECRET, "REPLACE");
  assert.equal(examples.SIGNING_KEY, undefined);
  assert.equal(examples.TURNSTILE_SECRET, "REPLACE");
  assert.deepEqual(template.assets.run_worker_first, [
    "/exchange",
    "/config",
    "/protected",
    "/.well-known/jwks.json",
  ]);
  assert.equal(template.preview_urls, false);
  assert.equal(template.observability.enabled, false);
  assert.equal(template.main, "apps/issuer/src/install-managed.js");
  assert.equal(template.d1_databases.length, 2);
  assert.equal(template.d1_databases[1].binding, "KEY_DB");
  assert.equal(template.d1_databases[0].binding, "DB");
  assert.equal(template.analytics_engine_datasets, undefined);
  assert.equal(template.routes, undefined);
  const simple = JSON.parse(read("deploy/wrangler.simple.json"));
  assert.equal(simple.d1_databases, undefined);
  assert.equal(simple.main, "../apps/issuer/src/worker.js");
  assert.notEqual(simple.name, template.name);
  assert.match(pkg.scripts.dev, /wrangler.simple.json/);
  assert.match(pkg.scripts["deploy:simple"], /wrangler.simple.json/);
  assert.match(
    read("README.md"),
    /deploy\.workers\.cloudflare\.com\/\?url=https%3A%2F%2Fgithub\.com%2Fandylee830914%2Fopenclientcheck/,
  );
});

test("fresh install initializes one encrypted ring on first use, rotates and never replaces a missing ring", async () => {
  const keyDb = new DatabaseSync(":memory:");
  for (const file of ["0001_ring.sql", "0002_initialization_guard.sql"])
    keyDb.exec(read("deploy/migrations/keys/" + file));
  const registry = database();
  registry.exec(initialAppSql(provisioned()));
  const binding = (db) => ({
    prepare(sql) {
      const query = db.prepare(sql);
      const bound = (...args) => ({
        first: async () => query.get(...args),
        run: async () => ({ meta: query.run(...args) }),
      });
      return { ...bound(), bind: bound };
    },
  });
  const input = {
    ...provisioned().vars,
    ...allowLimits(),
    DB: binding(registry),
    KEY_DB: binding(keyDb),
    KEY_WRAP_SECRET: "de".repeat(32),
    SITE_KEY: "public-key",
    TURNSTILE_SECRET: "private-key",
  };
  const env = managedInstallEnv(input);
  assert.throws(() =>
    managedInstallEnv({ ...input, KEY_WRAP_SECRET: "invalid" }),
  );
  assert.throws(() => managedInstallEnv({ ...input, SIGNING_KEY: "legacy" }));
  const jwks = (e = env) =>
    install.fetch(new Request(e.ISSUER + "/.well-known/jwks.json"), e);
  const replies = await Promise.all(Array.from({ length: 8 }, () => jwks()));
  assert.ok(replies.every((res) => res.status === 200));
  const sets = await Promise.all(replies.map((r) => r.json()));
  assert.ok(sets.every((set) => set.keys[0].kid === sets[0].keys[0].kid));
  assert.equal(sets[0].keys[0].d, undefined);
  const row = keyDb.prepare("SELECT * FROM signing_ring").get();
  assert.equal(row.revision, 1);
  assert.match(row.sealed, /^[\w-]+\.[\w-]+$/);
  assert.equal(
    keyDb
      .prepare("SELECT COUNT(*) AS count FROM signing_ring_initializations")
      .get().count,
    1,
  );
  const status = await command(env);
  assert.equal(status.nextOp, "stage");
  assert.equal(status.active, sets[0].keys[0].kid);
  const stage = await command(env, "stage", status.revision);
  assert.equal(stage.phase, "staged");
  assert.equal((await (await jwks()).json()).keys.length, 2);
  assert.equal(
    (await jwks({ ...env, KEY_WRAP_SECRET: "ad".repeat(32) })).status,
    503,
  );
  assert.equal(
    (await jwks({ ...env, ISSUER: "https://different.example" })).status,
    503,
  );
  const savedFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      Response.json({
        success: true,
        hostname: "viewer.example",
        action: "openclientcheck",
      });
    const exchange = await install.fetch(
      new Request(issuer + "/exchange", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ appId: "viewer", response: "mock-proof" }),
      }),
      env,
    );
    assert.equal(exchange.status, 200);
    const { token } = await exchange.json();
    assert.equal(
      (
        await install.fetch(
          new Request(issuer + "/protected", {
            headers: { Origin: origin, "X-App-Check": token },
          }),
          env,
        )
      ).status,
      200,
    );
  } finally {
    globalThis.fetch = savedFetch;
  }
  keyDb.exec("DELETE FROM signing_ring");
  assert.equal((await jwks()).status, 503);
  assert.equal(
    keyDb.prepare("SELECT COUNT(*) AS count FROM signing_ring").get().count,
    0,
  );
  registry.close();
  keyDb.close();
});
