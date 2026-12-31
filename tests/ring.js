import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { command, signingKeys } from "../apps/issuer/src/ring.js";
import { handle } from "../apps/admin/worker.js";
import worker from "../apps/issuer/src/worker.js";
import { createLocalJWKSet, generateKeyPair, exportJWK } from "jose";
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
    command(e, "stage", 1),
    command(e, "stage", 1),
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
      (await generateKeyPair("ES256", { extractable: true })).privateKey,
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
  const run = (email, origin = host, op = "stage") =>
    handle(
      new Request(host + "/api/keys", {
        method: "PUT",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ op, revision: 1 }),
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
  assert.deepEqual(await (await run("ops@example.com")).json(), {
    op: "stage",
    revision: 1,
  });
});
