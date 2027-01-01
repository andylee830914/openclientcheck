import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateKeyPair, exportJWK, createLocalJWKSet } from "jose";
import worker from "../apps/issuer/src/worker.js";
import { handle } from "../apps/admin/worker.js";
import { verifier } from "../packages/server/verify.js";
const ISSUER = "https://check.example",
  origin = "https://viewer.example",
  admin = "https://admin.example";
const pair = { siteKey: "public", secret: "real" };
async function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("deploy/migrations/registry/0001_apps.sql", "utf8"));
  db.exec(readFileSync("deploy/migrations/registry/0002_policies.sql", "utf8"));
  db.exec(
    readFileSync("deploy/migrations/registry/0003_installation.sql", "utf8"),
  );
  db.exec(
    readFileSync(
      "deploy/migrations/registry/0004_traffic_profiles.sql",
      "utf8",
    ),
  );
  function prepare(sql) {
    const s = db.prepare(sql);
    let args = [];
    return {
      bind(...values) {
        args = values;
        return this;
      },
      run() {
        return { meta: s.run(...args) };
      },
      first() {
        return s.get(...args);
      },
      all() {
        return { results: s.all(...args) };
      },
    };
  }
  const env = {
    ISSUER,
    DB: { prepare, batch: async (a) => a.map((s) => s.all()) },
    APP_CREDENTIALS: JSON.stringify({ viewer: pair, cms: pair }),
    SIGNING_KEY: JSON.stringify(
      await exportJWK(
        (await generateKeyPair("RS256", { extractable: true })).privateKey,
      ),
    ),
    ...allowLimits(),
  };
  const manage = (body) =>
    handle(
      new Request(
        admin + "/api/apps",
        body
          ? {
              method: "PUT",
              headers: { origin: admin, "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      ),
      env,
      async () => {},
    );
  const call = (id, debugToken, extras = {}) => {
    const body = JSON.stringify({
      appId: id,
      response: "fake",
      debugToken,
      ...extras,
    });
    return worker.fetch(
      new Request(ISSUER + "/exchange?appId=" + id, {
        method: "POST",
        body,
        headers: {
          origin,
          "Content-Type": "application/json",
          "Content-Length": String(body.length),
        },
      }),
      env,
    );
  };
  const keys = async () =>
    createLocalJWKSet(
      await (
        await worker.fetch(new Request(ISSUER + "/.well-known/jwks.json"), env)
      ).json(),
    );
  return { manage, call, keys, db, env };
}
const viewer = {
  op: "save",
  id: "viewer",
  revision: 0,
  origins: origin,
  enabled: true,
  debug: true,
};
test("managed app isolation, debug lifecycle and revision conflicts", async () => {
  const { manage, call, keys, db } = await fixture();
  assert.equal((await manage({ ...viewer, origins: "*" })).status, 400);
  for (const id of ["viewer", "cms"])
    assert.equal((await manage({ ...viewer, id })).status, 200);
  assert.equal((await manage(viewer)).status, 409);
  const issue = async () =>
    (await (await manage({ op: "issue", id: "viewer", revision: 1 })).json())
      .secret;
  const secret = await issue();
  const state = await (await manage()).json();
  assert.ok(secret);
  assert.ok(!JSON.stringify(state).includes(secret));
  assert.ok(!JSON.stringify(state).includes("digest"));
  assert.equal((await call("cms", secret)).status, 403);
  const { token } = await (await call("viewer", secret)).json();
  const set = await keys();
  await assert.rejects(verifier(ISSUER, "viewer", set)(token));
  assert.equal(
    (await verifier(ISSUER, "viewer", set, { debugOnly: true })(token))
      .provider,
    "debug",
  );
  await manage({ op: "revoke", id: "viewer", token: state.tokens[0].id });
  assert.equal((await call("viewer", secret)).status, 403);
  const expired = await issue();
  db.exec("UPDATE debug_tokens SET expires=0");
  assert.equal((await call("viewer", expired)).status, 403);
  await manage({ ...viewer, revision: 1, enabled: false });
  assert.equal((await call("viewer", secret)).status, 403);
  assert.equal(db.prepare("SELECT count(*) AS n FROM debug_tokens").get().n, 0);
});
test("separate apps require separate audiences and missing apps fail closed", async (t) => {
  const { manage, call, keys } = await fixture();
  await manage(viewer);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      hostname: "viewer.example",
      action: "openclientcheck",
    }),
  );
  const { token } = await (await call("viewer")).json();
  const set = await keys();
  await verifier(ISSUER, "viewer", set)(token);
  await assert.rejects(verifier(ISSUER, "cms", set)(token));
  assert.equal((await call("unknown")).status, 403);
});
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
test("rotation prepublishes, overlaps and retires without leaking private material", async (t) => {
  const { env, manage, call, keys } = await fixture();
  await manage(viewer);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      hostname: "viewer.example",
      action: "openclientcheck",
    }),
  );
  const cwd = mkdtempSync(tmpdir() + "/keytest-");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    cwd + "/secrets.json",
    JSON.stringify({ SIGNING_KEY: env.SIGNING_KEY }),
  );
  const step = (cmd) => {
    execFileSync(process.execPath, [resolve("scripts/rotate.js"), cmd], {
      cwd,
    });
    Object.assign(env, JSON.parse(readFileSync(cwd + "/secrets.json")));
  };
  const token = async () => (await (await call("viewer")).json()).token;
  const old = await token();
  step("stage");
  const staged = await keys();
  step("activate");
  const next = await token();
  for (const set of [staged, await keys()]) {
    await verifier(ISSUER, "viewer", set)(old);
    await verifier(ISSUER, "viewer", set)(next);
    assert.ok(set.jwks().keys.every((key) => !key.d));
  }
  step("retire");
  const final = verifier(ISSUER, "viewer", await keys());
  await assert.rejects(final(old));
  await final(next);
});
import { createAppCheck } from "../apps/issuer/public/sdk.js";
test("custom service proofs are scoped to their app, origin and provider", async () => {
  const { env, manage, call, keys } = await fixture();
  assert.equal((await manage({ ...viewer, provider: "debug" })).status, 400);
  assert.equal((await manage({ ...viewer, provider: "custom" })).status, 200);
  assert.equal((await call("viewer")).status, 503);
  let result = { success: true, origin, appId: "viewer" };
  env.CUSTOM_PROVIDER = {
    fetch: async (url, options) => {
      assert.equal(url, "https://provider.internal/verify");
      assert.deepEqual(JSON.parse(options.body), {
        appId: "viewer",
        origin,
        proof: "fake",
      });
      return Response.json(result);
    },
  };
  const { token } = await (await call("viewer")).json();
  const set = await keys();
  assert.equal(
    (await verifier(ISSUER, "viewer", set, { provider: "custom" })(token))
      .provider,
    "custom",
  );
  await assert.rejects(verifier(ISSUER, "viewer", set)(token));
  await assert.rejects(
    verifier(ISSUER, "viewer", set, { debugOnly: true })(token),
  );
  for (const patch of [
    { appId: "cms" },
    { origin: "https://other.example" },
    { success: "true" },
    { success: false },
  ]) {
    result = { success: true, origin, appId: "viewer", ...patch };
    assert.equal((await call("viewer")).status, 403);
  }
  env.CUSTOM_PROVIDER.fetch = async () => {
    throw Error("offline");
  };
  assert.equal((await call("viewer")).status, 503);
  assert.equal(
    (await manage({ ...viewer, provider: "turnstile", revision: 1 })).status,
    200,
  );
  assert.equal((await (await manage()).json()).apps[0].provider, "turnstile");
});
test("single-app service binding checks SDK contract and rejects provider switches", async (t) => {
  const { env } = await fixture();
  delete env.DB;
  Object.assign(env, {
    APP_ID: "viewer",
    ORIGINS: origin,
    PROVIDER: "custom",
    CUSTOM_PROVIDER: {
      fetch: async () =>
        Response.json({ success: true, origin, appId: "viewer" }),
    },
  });
  t.mock.method(globalThis, "fetch", async (url, opts) =>
    worker.fetch(
      new Request(url, {
        ...opts,
        headers: {
          ...opts.headers,
          origin,
          "content-length": String(opts.body.length),
        },
      }),
      env,
    ),
  );
  const cfg = {
    issuer: ISSUER,
    appId: "viewer",
    challenge: async () => "proof",
  };
  await assert.rejects(createAppCheck(cfg).getToken(), /400/);
  assert.ok(await createAppCheck({ ...cfg, provider: "custom" }).getToken());
  assert.throws(() =>
    createAppCheck({ ...cfg, provider: "custom", challenge: undefined }),
  );
});
test("opt-in refresh runs at half life, then stops on teardown", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(Math, "random", () => 0.5);
  let count = 0;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ token: "proof", expiresIn: 600 }),
  );
  const client = createAppCheck({
    issuer: ISSUER,
    appId: "viewer",
    isTokenAutoRefreshEnabled: true,
    challenge: async () => {
      count++;
      return "proof";
    },
  });
  await client.getToken();
  t.mock.timers.tick(269000);
  assert.equal(count, 1);
  t.mock.timers.tick(62000);
  await client.getToken();
  assert.equal(count, 2);
  client.stop();
  t.mock.timers.tick(600000);
  assert.equal(count, 2);
});
import { appGuard } from "../packages/server/guard.js";
import { cleanup } from "../packages/server/replay.js";
const validProof = (t) =>
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      hostname: "viewer.example",
      action: "openclientcheck",
    }),
  );
test("limited tokens are unique, action bound and consumed once even in monitor mode", async (t) => {
  validProof(t);
  const { manage, call, keys, env, db } = await fixture();
  await manage({ ...viewer, mode: "monitor" });
  const opts = { appId: "viewer", issuer: ISSUER, keys: await keys() };
  const protect = appGuard(env, { ...opts, action: "notebook.generate" });
  const request = (token) =>
    new Request("https://api.example", {
      headers: token ? { origin, "X-App-Check": token } : { origin },
    });
  const regular = await (await call("viewer")).json();
  assert.equal((await protect(request(regular.token))).allow, false);
  assert.equal((await protect(request())).allow, false);
  assert.equal((await appGuard(env, opts)(request())).allow, true);
  const limited = await (
    await call("viewer", undefined, { action: "notebook.generate" })
  ).json();
  assert.equal(limited.expiresIn, 60);
  const req = request(limited.token);
  const wrong = req.clone();
  wrong.headers.set("Origin", "https://other.example");
  assert.equal((await protect(wrong)).result, "origin");
  await assert.rejects(verifier(ISSUER, "viewer", opts.keys)(limited.token));
  assert.equal(
    (await appGuard(env, { ...opts, action: "other" })(req)).allow,
    false,
  );
  const results = await Promise.all(
    Array.from({ length: 12 }, () => protect(req)),
  );
  assert.equal(results.filter((r) => r.allow).length, 1);
  assert.equal(results.filter((r) => r.result === "replayed").length, 11);
  assert.equal(db.prepare("select count(*) n from spent_tokens").get().n, 1);
  db.exec("UPDATE spent_tokens SET expires=0");
  await cleanup(env);
  assert.equal(db.prepare("select count(*) n from spent_tokens").get().n, 0);
  db.exec("DROP TABLE spent_tokens");
  assert.equal((await protect(req)).allow, false);
  await manage({ ...viewer, enabled: false, revision: 1 });
  assert.equal(
    (await appGuard(env, opts)(request(regular.token))).allow,
    false,
  );
});
test("managed policies control TTL, refresh, limits and per-app metrics", async (t) => {
  validProof(t);
  const { manage, call, env, keys } = await fixture();
  for (const bad of [
    { mode: "unknown" },
    { rate_profile: "unknown" },
    { refresh: 1 },
    { ttl: 3601 },
    { ttl: 119 },
  ])
    assert.equal((await manage({ ...viewer, ...bad })).status, 400);
  const points = [];
  env.METRICS_ENABLED = "true";
  env.METRICS = { writeDataPoint: (v) => points.push(v) };
  let key;
  env.LIMIT_HIGH_IP = {
    limit: async (v) => {
      key = v.key;
      return { success: true };
    },
  };
  await manage({ ...viewer, ttl: 3600, refresh: true, rate_profile: "high" });
  await manage({ ...viewer, id: "cms" });
  const r = await (await call("viewer")).json();
  assert.equal(r.expiresIn, 3600);
  assert.equal(r.autoRefresh, true);
  assert.equal(key, ISSUER + ":viewer:unknown");
  await verifier(ISSUER, "viewer", await keys())(r.token);
  await call("cms");
  assert.match(points[0].blobs[5], /^[0-9a-f]{24}$/);
  assert.notEqual(points[0].blobs[5], points[1].blobs[5]);
  env.LIMIT_HIGH_IP.limit = async () => ({ success: false });
  assert.equal((await call("viewer")).status, 429);
  assert.equal((await call("cms")).status, 200);
  assert.equal(
    (
      await manage({
        ...viewer,
        revision: 1,
        ttl: 3600,
        refresh: true,
        rate_profile: "maximum",
      })
    ).status,
    200,
  );
  assert.equal((await call("viewer")).status, 200);
});
test("limited SDK never shares pending or cached proofs", async (t) => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    const { action } = JSON.parse(opts.body);
    return Response.json({
      token: (action || "regular") + ++n,
      expiresIn: action ? 60 : 600,
    });
  });
  const client = createAppCheck({
    issuer: ISSUER,
    appId: "viewer",
    challenge: async () => "proof",
  });
  const regular = await client.getToken();
  const out = await Promise.all([
    client.getLimitedUseToken("write"),
    client.getLimitedUseToken("write"),
  ]);
  assert.notEqual(...out);
  assert.equal(await client.getToken(), regular);
  await assert.rejects(client.getLimitedUseToken(""));
});
test("analytics query resolves an app to an internal label before querying", async (t) => {
  const { env, manage } = await fixture();
  await manage(viewer);
  let sql;
  t.mock.method(globalThis, "fetch", async (_, opts) => {
    sql = opts.body;
    return Response.json({ data: [] });
  });
  const get = (id) =>
    handle(
      new Request(admin + "/api/stats?range=24h&app=" + encodeURIComponent(id)),
      { ...env, CF_ACCOUNT_ID: "a".repeat(32), CF_ANALYTICS_TOKEN: "test" },
      async () => ({}),
    );
  assert.equal((await get("unknown")).status, 400);
  const data = await (await get("viewer")).json();
  assert.deepEqual(data.apps, ["viewer"]);
  assert.match(sql, /blob6 = '[0-9a-f]{24}'/);
  assert.ok(!sql.includes("viewer"));
});
test("static policies work without D1 and reject one-time issuance", async (t) => {
  validProof(t);
  const { env, call } = await fixture();
  delete env.DB;
  Object.assign(env, {
    APP_ID: "viewer",
    ORIGINS: origin,
    TURNSTILE_SECRET: "real",
    SITE_KEY: "public",
    TOKEN_TTL_SECONDS: 300,
    CHECK_MODE: "monitor",
  });
  assert.equal((await (await call("viewer")).json()).expiresIn, 300);
  assert.equal(
    (await call("viewer", undefined, { action: "generate" })).status,
    400,
  );
  assert.equal(
    (await worker.fetch(new Request(ISSUER + "/protected"), env)).status,
    200,
  );
  env.CHECK_MODE = "enforce";
  assert.equal(
    (await worker.fetch(new Request(ISSUER + "/protected"), env)).status,
    401,
  );
});
test("streaming requests without a content length still enforce the actual byte limit", async (t) => {
  validProof(t);
  const { manage, env } = await fixture();
  await manage(viewer);
  const post = (response) =>
    worker.fetch(
      new Request(ISSUER + "/exchange?appId=viewer", {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ appId: "viewer", response }),
      }),
      env,
    );
  assert.equal((await post("ok")).status, 200);
  assert.equal((await post("\u5927".repeat(1500))).status, 413);
});

test("static replacement preserves unrelated settings and does not bypass normal rotation", async (t) => {
  const cwd = mkdtempSync(tmpdir() + "/key-replacement-");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const prior = await exportJWK(
    (await generateKeyPair("ES256", { extractable: true })).privateKey,
  );
  const extra = await exportJWK(
    (await generateKeyPair("ES256", { extractable: true })).publicKey,
  );
  writeFileSync(
    cwd + "/secrets.json",
    JSON.stringify({
      SIGNING_KEY: JSON.stringify(prior),
      EXTRA_PUBLIC_KEY: JSON.stringify(extra),
      APP_ID: "fixture",
      TURNSTILE_SECRET: "fixture-value",
    }),
  );
  const execute = () =>
    execFileSync(
      process.execPath,
      [resolve("scripts/rotate.js"), "replace", "ML-DSA-44"],
      { cwd, stdio: "pipe" },
    );
  execute();
  const saved = JSON.parse(readFileSync(cwd + "/secrets.json", "utf8"));
  const current = JSON.parse(saved.SIGNING_KEY);
  assert.equal(current.alg, "ML-DSA-44");
  assert.equal(saved.EXTRA_PUBLIC_KEY, "");
  assert.equal(saved.TURNSTILE_SECRET, "fixture-value");
  assert.equal(saved.APP_ID, "fixture");
  assert.throws(execute, /Use normal rotation/);
});
