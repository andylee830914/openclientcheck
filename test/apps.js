import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateKeyPair, exportJWK, createLocalJWKSet } from "jose";
import worker from "../worker.js";
import { handle } from "../admin-worker.js";
import { verifier } from "../verify.js";
const ISSUER = "https://check.example",
  origin = "https://viewer.example",
  admin = "https://admin.example";
const pair = { siteKey: "public", secret: "real" };
async function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0001_apps.sql", "utf8"));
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
        (await generateKeyPair("ES256", { extractable: true })).privateKey,
      ),
    ),
    LIMIT: { limit: async () => ({ success: true }) },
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
  const call = (id, debugToken) => {
    const body = JSON.stringify({ appId: id, response: "fake", debugToken });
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
      action: "edgecheck",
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
      action: "edgecheck",
    }),
  );
  const cwd = mkdtempSync(tmpdir() + "/keytest-");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    cwd + "/secrets.json",
    JSON.stringify({ SIGNING_KEY: env.SIGNING_KEY }),
  );
  const step = (cmd) => {
    execFileSync(process.execPath, [resolve("rotate.js"), cmd], { cwd });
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
import { createAppCheck } from "../public/sdk.js";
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
  t.mock.timers.tick(299999);
  assert.equal(count, 1);
  t.mock.timers.tick(1);
  await client.getToken();
  assert.equal(count, 2);
  client.stop();
  t.mock.timers.tick(600000);
  assert.equal(count, 2);
});
