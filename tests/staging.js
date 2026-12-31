import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { generateKeyPair, exportJWK, createLocalJWKSet } from "jose";
import { stagingPlan } from "../scripts/staging-plan.js";
import staging from "../examples/staging/worker.js";
import issuer from "../apps/issuer/src/worker.js";
import { createRequestVerifier } from "@openclientcheck/server";
import { handle } from "../apps/admin/worker.js";

const accountId = "a".repeat(32),
  subdomain = "test-account",
  label = "qa-123",
  dbId = "11111111-1111-4111-8111-111111111111";
const settings = { accountId, subdomain, label };
const plan = stagingPlan({ ...settings, mode: "simple" });
test("staging plan isolates every resource from normal configurations", () => {
  const managed = stagingPlan({
    ...settings,
    mode: "managed",
    dbId,
    accessIssuer: "https://test.cloudflareaccess.com",
    accessAud: "b".repeat(64),
  });
  assert.equal(plan.name, "openclientcheck-stg-qa-123-simple");
  assert.equal(managed.name, "openclientcheck-stg-qa-123-managed");
  assert.equal(plan.config.d1_databases, undefined);
  assert.equal(
    managed.config.d1_databases[0].database_name,
    "openclientcheck-stg-qa-123-db",
  );
  assert.equal(managed.config.d1_databases[0].database_id, dbId);
  assert.equal(managed.adminConfig.d1_databases[0].database_id, dbId);
  assert.notEqual(managed.adminConfig.name, managed.config.name);
  assert.ok(managed.seedSql.includes(managed.origin));
  assert.ok(managed.seedSql.includes("openclientcheck_installation"));
  for (const p of [plan, managed]) {
    assert.equal(p.config.route, undefined);
    assert.equal(p.config.routes, undefined);
    assert.equal(p.config.preview_urls, false);
    assert.equal(p.config.vars.METRICS_ENABLED, "false");
    assert.equal(p.config.observability.enabled, false);
    assert.equal(p.config.vars.STAGING_ONLY, "true");
  }
  assert.equal(
    new Set(
      [...plan.config.ratelimits, ...managed.config.ratelimits].map(
        (x) => x.namespace_id,
      ),
    ).size,
    26,
  );
  assert.throws(() => stagingPlan({ ...settings, mode: "managed" }));
  assert.throws(() => stagingPlan({ ...settings, mode: "simple", dbId }));
  assert.throws(() =>
    stagingPlan({ ...settings, label: "../production", mode: "simple" }),
  );
  assert.throws(() =>
    stagingPlan({
      ...settings,
      mode: "simple",
      accessIssuer: "https://test.cloudflareaccess.com",
      accessAud: "b".repeat(64),
    }),
  );
});

async function fixture(t, mode) {
  const p =
    mode === "managed" ? stagingPlan({ ...settings, mode, dbId }) : plan;
  const origin = p.origin;
  const env = {
    ...p.config.vars,
    SIGNING_KEY: JSON.stringify(
      await exportJWK(
        (await generateKeyPair("ES256", { extractable: true })).privateKey,
      ),
    ),
    TURNSTILE_SECRET: "test-private-key",
    SITE_KEY: "test-public-key",
    ...allowLimits(),
    LIMIT_STAGING: { limit: async () => ({ success: true }) },
  };
  if (mode === "managed") {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    db.exec(readFileSync("deploy/migrations/registry/0001_apps.sql", "utf8"));
    db.exec(
      readFileSync("deploy/migrations/registry/0002_policies.sql", "utf8"),
    );
    db.exec(
      readFileSync("deploy/migrations/registry/0003_installation.sql", "utf8"),
    );
    db.exec(
      readFileSync(
        "deploy/migrations/registry/0004_traffic_profiles.sql",
        "utf8",
      ),
    );
    db.exec(p.seedSql);
    env.DB = {
      prepare(sql) {
        const stmt = db.prepare(sql);
        let args = [];
        return {
          bind(...values) {
            args = values;
            return this;
          },
          run() {
            return { meta: stmt.run(...args) };
          },
          first() {
            return stmt.get(...args);
          },
        };
      },
    };
    env.APP_CREDENTIALS = JSON.stringify({
      "staging-viewer": {
        siteKey: "test-public-key",
        secret: "test-private-key",
      },
    });
  }
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(
      url,
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    return Response.json({
      success: true,
      hostname: new URL(origin).hostname,
      action: "openclientcheck",
    });
  });
  const send = (path, init = {}, override = env) =>
    staging.fetch(new Request(origin + path, init), override);
  const exchange = async (action) => {
    const r = await send("/exchange", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({
        appId: "staging-viewer",
        response: "fixture",
        action,
      }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };
  return { env, origin, send, exchange };
}
test("a dedicated simple issuer accepts the Firebase-style header only on the staging route", async (t) => {
  const { env, origin, send, exchange } = await fixture(t, "simple");
  assert.equal((await send("/config")).status, 200);
  assert.equal((await send("/staging/compat")).status, 401);
  assert.equal(
    (await send("/config", {}, { ...env, STAGING_ONLY: "false" })).status,
    503,
  );
  assert.equal(
    (await staging.fetch(new Request("https://production.example/config"), env))
      .status,
    503,
  );
  assert.equal(
    (
      await send(
        "/config",
        {},
        { ...env, LIMIT_STAGING: { limit: async () => ({ success: false }) } },
      )
    ).status,
    429,
  );
  assert.equal(
    (await send("/config", {}, { ...env, LIMIT_STAGING: undefined })).status,
    503,
  );
  const token = await exchange();
  assert.equal(
    (
      await send("/staging/compat", {
        headers: { "X-Firebase-AppCheck": token },
      })
    ).status,
    200,
  );
  assert.equal(
    (await send("/staging/compat", { headers: { "X-App-Check": token } }))
      .status,
    401,
  );
  assert.equal(
    (await send("/protected", { headers: { "X-Firebase-AppCheck": token } }))
      .status,
    401,
  );
  assert.equal(
    (await send("/protected", { headers: { "X-App-Check": token } })).status,
    200,
  );
  assert.equal(
    (
      await send("/staging/compat", {
        headers: {
          "X-Firebase-AppCheck": token,
          Origin: "https://wrong.example",
        },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await send("/staging/limited", {
        method: "POST",
        headers: { "X-Firebase-AppCheck": token },
      })
    ).status,
    404,
  );
  const keys = createLocalJWKSet(
    await (await send("/.well-known/jwks.json")).json(),
  );
  const aliased = createRequestVerifier({
    issuer: origin,
    appId: "staging-viewer",
    origins: [origin],
    keys,
    headerName: "X-Firebase-AppCheck",
  });
  assert.equal(
    (
      await aliased(
        new Request(origin, { headers: { "X-Firebase-AppCheck": token } }),
      )
    ).aud,
    "staging-viewer",
  );
  await assert.rejects(
    aliased(new Request(origin, { headers: { "X-App-Check": token } })),
  );
  assert.throws(() =>
    createRequestVerifier({
      issuer: origin,
      appId: "staging-viewer",
      origins: [origin],
      keys,
      headerName: "bad header",
    }),
  );
  // The production entry point never executes a staging-specific route.
  const normal = {
    ...env,
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
  };
  assert.equal(
    (
      await issuer.fetch(
        new Request(origin + "/staging/compat", {
          headers: { "X-Firebase-AppCheck": token },
        }),
        normal,
      )
    ).status,
    404,
  );
});
test("managed staging consumes a fresh action-bound token exactly once", async (t) => {
  const { send, exchange } = await fixture(t, "managed");
  const regular = await exchange();
  assert.equal(
    (
      await send("/staging/compat", {
        headers: { "X-Firebase-AppCheck": regular },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await send("/staging/limited", {
        method: "POST",
        headers: { "X-Firebase-AppCheck": regular },
      })
    ).status,
    401,
  );
  const token = await exchange("staging.replay");
  const init = { method: "POST", headers: { "X-Firebase-AppCheck": token } };
  assert.equal((await send("/staging/limited", init)).status, 200);
  const replay = await send("/staging/limited", init);
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).result, "replayed");
});
test("admin displays unconfigured analytics without making an external query", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Must not fetch");
  });
  const result = await handle(
    new Request("https://admin.example/api/stats?range=24h"),
    {},
    async () => ({}),
  );
  assert.equal(result.status, 200);
  assert.equal((await result.json()).metricsAvailable, false);
  assert.equal(f.mock.callCount(), 0);
});

test("staging secret preparation refuses wrong-host widgets and never overwrites keys", (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "openclientcheck-staging-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, plan.dir);
  mkdirSync(dir, { recursive: true });
  const config = join(dir, "wrangler.json"),
    widget = join(dir, "widget.json"),
    secrets = join(dir, "secrets.json");
  writeFileSync(config, JSON.stringify(plan.config));
  const fake = {
    sitekey: "fixture-public",
    secret: "fixture-private",
    mode: "managed",
    clearance_level: "no_clearance",
  };
  const script = fileURLToPath(
    new URL("../scripts/staging-secrets.js", import.meta.url),
  );
  const run = () =>
    spawnSync(
      process.execPath,
      [script, "--config", config, "--widget", widget],
      { cwd: root, encoding: "utf8" },
    );
  writeFileSync(
    widget,
    JSON.stringify({ ...fake, domains: ["production.example"] }),
  );
  assert.notEqual(run().status, 0);
  writeFileSync(
    widget,
    JSON.stringify({ ...fake, domains: [new URL(plan.origin).hostname] }),
  );
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!result.stdout.includes(fake.secret));
  const before = readFileSync(secrets, "utf8");
  assert.equal(JSON.parse(before).TURNSTILE_SECRET, fake.secret);
  assert.equal(statSync(secrets).mode & 0o777, 0o600);
  assert.notEqual(run().status, 0);
  assert.equal(readFileSync(secrets, "utf8"), before);
});
