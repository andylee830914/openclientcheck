import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateKeyPair, exportJWK, createLocalJWKSet } from "jose";
import { initializeApp, deleteApp } from "firebase/app";
import {
  initializeAppCheck,
  getToken,
  onTokenChanged,
  getLimitedUseToken as firebaseLimited,
} from "firebase/app-check";
import { Hono } from "hono";
import {
  createAppCheck,
  createClientCheck,
  createProofExchange,
} from "@openclientcheck/web";
import {
  OpenClientCheckProvider,
  getOpenClientCheckLimitedUseToken,
} from "@openclientcheck/firebase";
import { createRequestVerifier } from "@openclientcheck/server";
import { openClientCheck } from "@openclientcheck/hono";
import worker from "../apps/issuer/src/worker.js";

const issuer = "https://check.example",
  origin = "https://viewer.example",
  appId = "viewer";
const request = (token, from = origin) =>
  new Request(origin + "/api/data", {
    headers: { "X-App-Check": token, Origin: from },
  });

async function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync("deploy/migrations/registry/0001_apps.sql", "utf8"));
  db.exec(readFileSync("deploy/migrations/registry/0002_policies.sql", "utf8"));
  db.exec(readFileSync("deploy/migrations/registry/0003_installation.sql", "utf8"));
  db.exec(readFileSync("deploy/migrations/registry/0004_traffic_profiles.sql", "utf8"));
  db.prepare(
    "INSERT INTO apps(id, origins, enabled, debug) VALUES(?,?,1,0)",
  ).run(appId, origin);
  const env = {
    ISSUER: issuer,
    DB: {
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
    },
    APP_CREDENTIALS: JSON.stringify({
      viewer: { siteKey: "public", secret: "mock" },
    }),
    SIGNING_KEY: JSON.stringify(
      await exportJWK(
        (await generateKeyPair("ES256", { extractable: true })).privateKey,
      ),
    ),
    ...allowLimits(),
  };
  let exchanges = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const endpoint = new URL(url);
    if (
      endpoint.href ===
      "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    )
      return Response.json({
        success: true,
        hostname: "viewer.example",
        action: "openclientcheck",
      });
    assert.equal(endpoint.origin, issuer);
    if (endpoint.pathname === "/exchange") exchanges++;
    const headers = new Headers(opts?.headers);
    headers.set("Origin", origin);
    return worker.fetch(new Request(endpoint, { ...opts, headers }), env);
  });
  const keys = createLocalJWKSet(
    await (await fetch(issuer + "/.well-known/jwks.json")).json(),
  );
  return { env, keys, count: () => exchanges };
}

test("official Firebase App Check SDK obtains, caches, refreshes and announces OpenClientCheck proofs", async (t) => {
  const { env, keys, count } = await fixture(t);
  const app = initializeApp(
    { appId: "1:123:web:openclientcheck", apiKey: "not-a-real-key" },
    "openclientcheck-sdk-test",
  );
  t.after(() => deleteApp(app));
  const provider = new OpenClientCheckProvider({
    issuer,
    appId,
    challenge: async () => "fixture-proof",
  });
  const appCheck = initializeAppCheck(app, {
    provider,
    isTokenAutoRefreshEnabled: false,
  });
  const seen = [];
  const unsubscribe = onTokenChanged(appCheck, (result) =>
    seen.push(result.token),
  );
  t.after(unsubscribe);
  const verify = createRequestVerifier({
    issuer,
    appId,
    origins: [origin],
    keys,
  });
  const first = await getToken(appCheck);
  assert.equal((await verify(request(first.token))).aud, appId);
  assert.equal((await getToken(appCheck)).token, first.token);
  assert.equal(count(), 1);
  const refreshed = await getToken(appCheck, true);
  assert.notEqual(refreshed.token, first.token);
  assert.equal(count(), 2);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(seen.includes(refreshed.token));
  const limited = createRequestVerifier({
    issuer,
    appId,
    origins: [origin],
    keys,
    limited: { db: env.DB, action: "notes.generate" },
  });
  const { token } = await getOpenClientCheckLimitedUseToken(
    provider,
    "notes.generate",
  );
  await assert.rejects(limited(request(token, "https://wrong.example")));
  await assert.rejects(verify(request(token)));
  assert.equal((await limited(request(token))).action, "notes.generate");
  await assert.rejects(limited(request(token)), { code: "REPLAY" });
  // Firebase's API has no action parameter and cannot issue an OpenClientCheck one-time credential.
  const standard = await firebaseLimited(appCheck);
  await assert.rejects(limited(request(standard.token)));
  assert.equal((await getToken(appCheck)).token, refreshed.token);
});

test("standalone and Hono packages enforce issuer, audience and origin", async (t) => {
  const { keys } = await fixture(t);
  const client = createClientCheck({
    issuer,
    appId,
    challenge: async () => "proof",
  });
  t.after(() => client.stop());
  const token = await client.getToken();
  const app = new Hono();
  app.use(
    "/api/*",
    openClientCheck({ issuer, appId, origins: [origin], keys }),
  );
  app.get("/api/data", (c) =>
    c.json({ audience: c.get("openclientcheck").aud }),
  );
  assert.equal(
    (await app.fetch(new Request(origin + "/api/data"))).status,
    401,
  );
  const allowed = await app.fetch(request(token));
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).audience, appId);
  assert.equal(
    (await app.fetch(request(token, "https://other.example"))).status,
    401,
  );
  const wrong = createRequestVerifier({
    issuer,
    appId: "other",
    origins: [origin],
    keys,
  });
  await assert.rejects(wrong(request(token)));
  assert.throws(() => createRequestVerifier({ issuer, appId, origins: [] }));
});

test("exchange ignores cookies and rejects malformed responses and debug limited use", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    calls++;
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "error");
    return Response.json({ token: "", expiresIn: 600 });
  });
  const exchange = createProofExchange({
    issuer,
    appId,
    challenge: async () => "proof",
  });
  await assert.rejects(exchange.getToken(), /Invalid token response/);
  await assert.rejects(exchange.getLimitedUseToken(""), /Action required/);
  await assert.rejects(
    createProofExchange({
      issuer,
      appId,
      debugToken: "development",
    }).getLimitedUseToken("write"),
    /Invalid limited-use action/,
  );
  assert.equal(calls, 1);
  assert.throws(() =>
    createProofExchange({ issuer: "https://example.com/path", appId }),
  );
});

test("browser SDK discovers configuration lazily and serializes fresh Turnstile challenges", async (t) => {
  let settingsReads = 0,
    exchanges = 0,
    renders = 0,
    active = 0;
  const previousWindow = globalThis.window;
  globalThis.window = {
    turnstile: {
      render(_container, options) {
        assert.equal(options.sitekey, "public-site-key");
        assert.equal(options.action, "openclientcheck");
        assert.equal(active++, 0);
        const id = ++renders;
        queueMicrotask(() => options.callback("proof-" + id));
        return id;
      },
      remove() {
        active--;
      },
    },
  };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (new URL(url).pathname === "/config") {
      settingsReads++;
      return Response.json({
        appId,
        provider: "turnstile",
        siteKey: "public-site-key",
      });
    }
    const { action, response } = JSON.parse(options.body);
    assert.match(response, /^proof-[1-3]$/);
    return Response.json({
      token: "token-" + ++exchanges,
      expiresIn: action ? 60 : 600,
    });
  });
  const client = createClientCheck({ issuer, appId, container: "#widget" });
  t.after(() => client.stop());
  assert.equal(settingsReads, 0);
  const regular = client.getToken();
  const one = client.getLimitedUseToken("write"),
    two = client.getLimitedUseToken("write");
  const tokens = await Promise.all([regular, one, two]);
  assert.equal(new Set(tokens).size, 3);
  assert.equal(settingsReads, 1);
  assert.equal(renders, 3);
  assert.equal(active, 0);
  assert.equal(await client.getToken(), tokens[0]);
});
test("the earlier standalone SDK factory remains a compatible alias", () => {
  assert.equal(createAppCheck, createClientCheck);
});
