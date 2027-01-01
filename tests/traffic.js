import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK } from "jose";
import {
  trafficBindings,
  trafficMetadata,
  admitIngress,
  admitExchange,
  DEFAULT_TRAFFIC_PROFILES,
  DEFAULT_CEILINGS,
} from "../apps/issuer/src/traffic.js";
import worker from "../apps/issuer/src/worker.js";
import {
  createClientCheck,
  createProofExchange,
  ClientCheckRetryError,
} from "@openclientcheck/web";
import {
  createAdminConfig,
  reuseAdminConfig,
  configureAccess,
} from "../scripts/admin-install.js";
import { allowLimits } from "./helpers/limit-fixture.js";

const origin = "https://viewer.example";
const issuer = "https://issuer.account.workers.dev";
const request = (
  path = "/exchange",
  body = { appId: "viewer", response: "proof" },
) =>
  new Request(issuer + path, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
    },
    body: JSON.stringify(body),
  });
// Deterministic single-location approximation for load sizing only, not actual CF behavior.
function counters(config = { ratelimits: trafficBindings() }) {
  const counts = new Map();
  const bindings = Object.fromEntries(
    config.ratelimits.map(({ name, simple }) => [
      name,
      {
        limit: async ({ key }) => {
          const bucket = name + ":" + key;
          const count = counts.get(bucket) ?? 0;
          if (count >= simple.limit) return { success: false };
          counts.set(bucket, count + 1);
          return { success: true };
        },
      },
    ]),
  );
  return {
    ...bindings,
    ISSUER: issuer,
    APP_ID: "viewer",
    RATE_PROFILE: "standard",
  };
}

test("all five profiles and custom deployment limits match Admin metadata", () => {
  const cfg = JSON.parse(readFileSync("wrangler.json"));
  assert.deepEqual(trafficMetadata(cfg), {
    profiles: DEFAULT_TRAFFIC_PROFILES,
    ceilings: DEFAULT_CEILINGS,
  });
  cfg.ratelimits.find((b) => b.name === "LIMIT_HIGH_IP").simple.limit = 2500;
  assert.equal(trafficMetadata(cfg).profiles.high.ip, 2500);
  const broken = structuredClone(cfg);
  broken.ratelimits[1].namespace_id = broken.ratelimits[0].namespace_id;
  assert.throws(() => trafficMetadata(broken), /unique/);
  cfg.name = "issuer";
  cfg.vars = { ISSUER: issuer, APP_ID: "viewer", ORIGINS: origin };
  cfg.d1_databases[0].database_id = "12345678-1234-1234-1234-123456789abc";
  cfg.d1_databases[1].database_id = "12345678-1234-1234-1234-123456789abd";
  const admin = createAdminConfig(cfg);
  assert.equal(admin.vars.TRAFFIC_LIMITS.profiles.high.ip, 2500);
  const signed = configureAccess(admin, {
    ACCESS_ISSUER: "https://team.cloudflareaccess.com",
    ACCESS_AUD: "a".repeat(64),
  });
  cfg.ratelimits.find((b) => b.name === "LIMIT_HIGH_IP").simple.limit = 3000;
  const updated = reuseAdminConfig(createAdminConfig(cfg), signed);
  assert.equal(updated.vars.TRAFFIC_LIMITS.profiles.high.ip, 3000);
  assert.equal(updated.vars.ACCESS_AUD, signed.vars.ACCESS_AUD);
});
test("simulated 1,000 simultaneous visitors behind a shared IP fit High and larger profiles", async () => {
  for (const profile of ["standard", "high", "very_high", "maximum"]) {
    const env = counters();
    env.RATE_PROFILE = profile;
    let allowed = 0;
    for (let i = 0; i < 1000; i++) {
      const req = request();
      // Model the public config, browser preflight and exchange per arrival.
      assert.equal(await admitIngress(env, req), true);
      assert.equal(await admitIngress(env, req), true);
      if ((await admitIngress(env, req)) && (await admitExchange(env, req)))
        allowed++;
    }
    assert.equal(allowed, profile === "standard" ? 600 : 1000);
  }
});
test("separate app and issuer ceilings resist arbitrary app/IP changes, and missing bindings fail closed", async () => {
  const cfg = { ratelimits: trafficBindings() };
  cfg.ratelimits.find((b) => b.name === "LIMIT_INGRESS").simple.limit = 10;
  cfg.ratelimits.find((b) => b.name === "LIMIT_ISSUER").simple.limit = 4;
  cfg.ratelimits.find((b) => b.name === "LIMIT_STANDARD_IP").simple.limit = 10;
  cfg.ratelimits.find((b) => b.name === "LIMIT_STANDARD_APP").simple.limit = 2;
  const env = counters(cfg);
  for (let i = 0; i < 4; i++) {
    const req = new Request(issuer + "/exchange", {
      headers: { "CF-Connecting-IP": "ip-" + i },
    });
    assert.equal(await admitIngress(env, req), true);
    env.APP_ID = i === 3 ? "other" : "viewer";
    assert.equal(await admitExchange(env, req), i !== 2);
  }
  assert.equal(
    await admitIngress(
      env,
      new Request(issuer + "/exchange", {
        headers: { "CF-Connecting-IP": "new" },
      }),
    ),
    false,
  );
  delete env.LIMIT_STANDARD_APP;
  await assert.rejects(admitExchange(env, request()), /unavailable/);
});
test("malformed and ingress-limited requests never touch D1, KV or the provider", async (t) => {
  let reads = 0,
    provider = 0;
  t.mock.method(globalThis, "fetch", async () => {
    provider++;
    return Response.json({ success: true });
  });
  const env = {
    ...allowLimits(),
    ISSUER: issuer,
    APP_ID: "viewer",
    SIGNING_KEY: "unused",
    DB: {
      prepare() {
        reads++;
        throw Error("must not run");
      },
    },
    SETTINGS: {
      get() {
        reads++;
        throw Error("must not run");
      },
    },
  };
  const malformed = await worker.fetch(
    request("/exchange", { appId: "viewer", response: "" }),
    env,
  );
  assert.equal(malformed.status, 400);
  assert.equal(malformed.headers.get("Access-Control-Allow-Origin"), origin);
  env.LIMIT_ISSUER = { limit: async () => ({ success: false }) };
  const res = await worker.fetch(request(), env);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "60");
  assert.equal(res.headers.get("Access-Control-Expose-Headers"), "Retry-After");
  assert.equal(reads, 0);
  assert.equal(provider, 0);
});
test("30-minute issuance, cacheable config and the limited token lifetime remain distinct", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      success: true,
      hostname: "viewer.example",
      action: "openclientcheck",
    }),
  );
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const env = {
    ...allowLimits(),
    ISSUER: issuer,
    APP_ID: "viewer",
    SIGNING_KEY: JSON.stringify(await exportJWK(privateKey)),
    SITE_KEY: "site",
    TURNSTILE_SECRET: "secret",
    ORIGINS: origin,
  };
  const cfg = await worker.fetch(
    new Request(issuer + "/config", { headers: { Origin: origin } }),
    env,
  );
  assert.equal(cfg.status, 200);
  assert.equal((await cfg.json()).ttl, 1800);
  assert.match(cfg.headers.get("cache-control"), /private, max-age=60/);
  const res = await worker.fetch(request(), env);
  assert.equal((await res.json()).expiresIn, 1800);
  assert.equal(res.headers.get("cache-control"), "no-store");
});
test("migration preserves configured TTLs and debug grants; legacy profiles remain readable", () => {
  const db = new DatabaseSync(":memory:");
  for (const file of [
    "0001_apps.sql",
    "0002_policies.sql",
    "0003_installation.sql",
  ])
    db.exec(readFileSync("deploy/migrations/registry/" + file, "utf8"));
  db.exec(
    "INSERT INTO apps(id,origins,enabled,debug,ttl,rpm) VALUES('old','https://viewer.example',1,1,900,60)",
  );
  db.exec(
    "INSERT INTO debug_tokens(id,app,digest,expires) VALUES('token','old','digest',9999999999999)",
  );
  db.exec(
    readFileSync(
      "deploy/migrations/registry/0004_traffic_profiles.sql",
      "utf8",
    ),
  );
  assert.equal(
    db.prepare("SELECT ttl FROM apps WHERE id='old'").get().ttl,
    900,
  );
  assert.equal(
    db.prepare("SELECT rate_profile FROM apps WHERE id='old'").get()
      .rate_profile,
    null,
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM debug_tokens").get().n, 1);
  db.close();
});
test("429 backoff respects Retry-After without asking Turnstile again or reusing a proof", async (t) => {
  let now = 1000000,
    challenges = 0,
    calls = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(Math, "random", () => 0);
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1
      ? Response.json(
          { error: "rate_limit" },
          { status: 429, headers: { "Retry-After": "90" } },
        )
      : Response.json({ token: "new", expiresIn: 1800 });
  });
  const client = createProofExchange({
    issuer,
    appId: "viewer",
    challenge: async () => {
      challenges++;
      return "proof-" + challenges;
    },
  });
  await assert.rejects(
    client.getToken(),
    (e) => e instanceof ClientCheckRetryError && e.retryAfterMs === 90000,
  );
  await assert.rejects(
    client.getLimitedUseToken("notes.generate"),
    ClientCheckRetryError,
  );
  now += 89999;
  await assert.rejects(client.getToken(), ClientCheckRetryError);
  assert.equal(calls, 1);
  assert.equal(challenges, 1);
  now++;
  assert.equal((await client.getToken()).token, "new");
  assert.equal(challenges, 2);
});
test("an already-valid regular token survives temporary backoff but expires normally", async (t) => {
  let now = 1000000,
    calls = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(Math, "random", () => 0.5);
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1
      ? Response.json({ token: "old", expiresIn: 1800 })
      : Response.json(
          { error: "rate_limit" },
          { status: 429, headers: { "Retry-After": "60" } },
        );
  });
  const client = createClientCheck({
    issuer,
    appId: "viewer",
    challenge: async () => "proof",
  });
  assert.equal(await client.getToken(), "old");
  now += 1790000;
  assert.equal(await client.getToken(), "old");
  await assert.rejects(client.getToken(true), ClientCheckRetryError);
  assert.equal(calls, 2);
  now += 10000;
  await assert.rejects(client.getToken(), ClientCheckRetryError);
  assert.equal(calls, 2);
});
