import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { command, signingKeys } from "../apps/issuer/src/ring.js";
import { handle } from "../apps/admin/worker.js";
import worker from "../apps/issuer/src/worker.js";
import {
  createLocalJWKSet,
  generateKeyPair,
  exportJWK,
  base64url,
  decodeProtectedHeader,
} from "jose";
import { verifier } from "../packages/server/verify.js";
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("deploy/migrations/keys/0001_ring.sql", "utf8"));
  const KEY_DB = {
    prepare(sql) {
      const s = db.prepare(sql);
      return {
        bind(...a) {
          return {
            first: async () => s.get(...a),
            run: async () => ({ meta: s.run(...a) }),
          };
        },
      };
    },
  };
  const env = {
    KEY_DB,
    KEY_WRAP_SECRET: "ac".repeat(32),
    ISSUER: "https://check.example",
    KEY_MODE: "prepare",
    APP_ID: "web",
    TURNSTILE_SECRET: "private",
    SITE_KEY: "public",
    ORIGINS: "https://web.example",
    ...allowLimits(),
  };
  const jwks = async () =>
    await (
      await worker.fetch(
        new Request(env.ISSUER + "/.well-known/jwks.json"),
        env,
      )
    ).json();
  const issue = async () =>
    (
      await (
        await worker.fetch(
          new Request(env.ISSUER + "/exchange", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: env.ORIGINS,
              "Content-Length": "32",
            },
            body: JSON.stringify({ appId: "web", response: "pass" }),
          }),
          env,
        )
      ).json()
    ).token;
  return { db, env, jwks, issue };
}
test("managed rotation gates, stale command, signature overlap and encrypted storage", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      action: "openclientcheck",
      hostname: "web.example",
    }),
  );
  const { db, env: e, jwks, issue } = setup();
  const initial = await command(e, "initialize", 0);
  assert.equal(initial.nextOp, null);
  e.KEY_MODE = "managed";
  const old = (await signingKeys(e)).key;
  const votes = await Promise.all([
    command(e, "stage", 1, "ML-DSA-44"),
    command(e, "stage", 1, "ML-DSA-44"),
  ]);
  assert.equal(votes.filter((r) => r.conflict).length, 1);
  assert.equal((await command(e, "activate", 2)).conflict, true);
  const publicRing = await jwks();
  assert.equal(publicRing.keys.length, 2);
  assert.ok(
    !JSON.stringify([
      publicRing,
      initial,
      votes,
      db.prepare("SELECT * FROM signing_ring").all(),
    ]).includes(old.d),
  );
  t.mock.timers.tick(900000);
  const first = await issue();
  const status = await command(e, "activate", 2);
  assert.equal(status.secondary, initial.active);
  assert.equal((await command(e, "retire", 3)).conflict, true);
  const second = await issue();
  assert.equal(decodeProtectedHeader(first).alg, "RS256");
  assert.equal(decodeProtectedHeader(second).alg, "ML-DSA-44");
  assert.equal(status.activeAlgorithm, "ML-DSA-44");
  assert.equal(status.secondaryAlgorithm, "RS256");
  for (const set of [publicRing, await jwks()]) {
    const verify = verifier(e.ISSUER, "web", createLocalJWKSet(set));
    await verify(first);
    await verify(second);
  }
  t.mock.timers.tick(900000);
  assert.ok((await command(e, "retire", 3)).conflict);
  t.mock.timers.tick(3000000);
  assert.equal((await command(e, "retire", 3)).secondary, null);
  assert.equal((await jwks()).keys.length, 1);
  await assert.rejects(signingKeys({ ...e, KEY_WRAP_SECRET: "cd".repeat(32) }));
  db.exec("DELETE FROM signing_ring");
  await assert.rejects(signingKeys({ ...e, SIGNING_KEY: JSON.stringify(old) }));
});
test("managed adoption preserves existing kid", async () => {
  const { env, jwks } = setup();
  env.SIGNING_KEY = JSON.stringify(
    await exportJWK(
      (await generateKeyPair("RS256", { extractable: true })).privateKey,
    ),
  );
  const before = await jwks();
  await command(env, "initialize", 0);
  env.KEY_MODE = "managed";
  delete env.SIGNING_KEY;
  assert.deepEqual(await jwks(), before);
});
test("key operation requires operator, current origin and a recognized action", async () => {
  const host = "https://admin.example",
    e = {
      KEY_OPERATORS: "ops@example.com",
      KEY_ADMIN: { rotation: async (op, revision) => ({ op, revision }) },
    };
  const run = (email, origin = host, op = "stage", algorithm) =>
    handle(
      new Request(host + "/api/keys", {
        method: "PUT",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ op, revision: 1, algorithm }),
      }),
      e,
      async () => ({ email }),
    );
  assert.equal((await run("viewer@example.com")).status, 403);
  assert.equal(
    (await run("ops@example.com", "https://other.example")).status,
    403,
  );
  assert.equal((await run("ops@example.com", host, "unknown")).status, 400);
  assert.equal(
    (await run("viewer@example.com", host, "replace", "RS256")).status,
    403,
  );
  assert.equal(
    (await run("ops@example.com", "https://other.example", "replace", "RS256"))
      .status,
    403,
  );
  assert.equal(
    (await run("ops@example.com", host, "replace", "ES256")).status,
    400,
  );
  assert.deepEqual(await (await run("ops@example.com")).json(), {
    op: "stage",
    revision: 1,
  });
});

test("unsupported managed ring fails closed until an authorized revision-checked replacement", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      action: "openclientcheck",
      hostname: "web.example",
    }),
  );
  const { db, env: e, jwks, issue } = setup();
  t.after(() => db.close());
  e.KEY_MODE = "managed";
  const old = await exportJWK(
    (await generateKeyPair("ES256", { extractable: true })).privateKey,
  );
  const revision = 7,
    iv = crypto.getRandomValues(new Uint8Array(12)),
    encoder = new TextEncoder();
  const wrap = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(e.KEY_WRAP_SECRET.match(/../g), (s) => parseInt(s, 16)),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode(
        JSON.stringify(["openclientcheck-v1", e.ISSUER, revision]),
      ),
    },
    wrap,
    encoder.encode(JSON.stringify({ active: old })),
  );
  const sealed =
    base64url.encode(iv) + "." + base64url.encode(new Uint8Array(ciphertext));
  db.prepare("INSERT INTO signing_ring VALUES(?,?,?)").run(
    e.ISSUER,
    revision,
    sealed,
  );
  assert.equal((await command(e)).phase, "incompatible");
  assert.equal((await command(e)).nextOp, "replace");
  assert.equal((await jwks()).error, "unavailable");
  assert.equal(await issue(), undefined);
  await assert.rejects(signingKeys(e), /unsupported/);
  assert.equal((await command(e, "stage", revision)).conflict, true);
  assert.equal(
    (await command(e, "replace", revision - 1, "RS256")).conflict,
    true,
  );
  assert.equal((await command(e, "replace", revision, "ES256")).conflict, true);
  assert.equal(
    db.prepare("SELECT sealed FROM signing_ring").get().sealed,
    sealed,
  );
  const results = await Promise.all([
    command(e, "replace", revision, "ML-DSA-44"),
    command(e, "replace", revision, "ML-DSA-44"),
  ]);
  assert.equal(results.filter((r) => r.conflict).length, 1);
  const status = await command(e);
  assert.equal(status.activeAlgorithm, "ML-DSA-44");
  assert.equal(status.revision, revision + 1);
  assert.equal(status.nextOp, "stage");
  assert.equal(
    (await command(e, "replace", revision + 1, "RS256")).conflict,
    true,
  );
  const published = await jwks();
  assert.equal(published.keys.length, 1);
  assert.equal(published.keys[0].alg, "ML-DSA-44");
  assert.ok(!("priv" in published.keys[0]));
  await verifier(e.ISSUER, "web", createLocalJWKSet(published), {
    algorithms: ["ML-DSA-44"],
  })(await issue());
});
