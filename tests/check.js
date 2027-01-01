import { allowLimits } from "./helpers/limit-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  generateKeyPair,
  exportJWK,
  createLocalJWKSet,
  SignJWT,
  decodeProtectedHeader,
} from "jose";
import { generateSigningKey, publicKey } from "../apps/issuer/src/keys.js";
import { createRequestVerifier } from "../packages/server/index.js";
import worker from "../apps/issuer/src/worker.js";
import { verifier } from "../packages/server/verify.js";
import { createAppCheck } from "../apps/issuer/public/sdk.js";
const issuer = "https://check.example",
  origin = "https://app.example",
  appId = "web";
const { privateKey } = await generateKeyPair("RS256", { extractable: true });
const env = {
  ISSUER: issuer,
  ORIGINS: origin,
  APP_ID: appId,
  SITE_KEY: "public",
  TURNSTILE_SECRET: "mock",
  SIGNING_KEY: JSON.stringify(await exportJWK(privateKey)),
  ...allowLimits(),
};
const send = (path, init, e = env) =>
  worker.fetch(new Request(issuer + path, init), e);
const exchange = (o = origin, e = env) =>
  send(
    "/exchange",
    {
      method: "POST",
      headers: {
        origin: o,
        "content-type": "application/json",
        "content-length": "33",
      },
      body: JSON.stringify({ appId, response: "hello" }),
    },
    e,
  );
const valid = {
  success: true,
  hostname: "app.example",
  action: "openclientcheck",
};
const mock = (t, data) =>
  t.mock.method(globalThis, "fetch", async () => Response.json(data));
const jwks = await (await send("/.well-known/jwks.json")).json();
const keys = createLocalJWKSet(jwks);
test("public keys only", () => assert.ok(!("d" in jwks.keys[0])));
test("exchange and verify in Worker and backend", async (t) => {
  mock(t, valid);
  const { token } = await (await exchange()).json();
  assert.equal((await verifier(issuer, appId, keys)(token)).origin, origin);
  assert.equal(
    (await send("/protected", { headers: { "X-App-Check": token } })).status,
    200,
  );
  await assert.rejects(verifier(issuer, "other", keys)(token));
  await assert.rejects(verifier("https://other.example", appId, keys)(token));
  await assert.rejects(verifier(issuer, appId, keys)(token + "x"));
});
test("expired token", async () => {
  const token = await new SignJWT({ origin })
    .setProtectedHeader({ alg: "RS256", typ: "openclientcheck+jwt" })
    .setIssuer(issuer)
    .setAudience(appId)
    .setJti("test")
    .setIssuedAt()
    .setExpirationTime(100)
    .sign(privateKey);
  await assert.rejects(verifier(issuer, appId, keys)(token), {
    code: "ERR_JWT_EXPIRED",
  });
});
for (const patch of [
  { success: false },
  { hostname: "other.example" },
  { action: "login" },
]) {
  test("reject " + JSON.stringify(patch), async (t) => {
    mock(t, { ...valid, ...patch });
    assert.equal((await exchange()).status, 403);
  });
}
test("provider redirects fail closed on older Workers without following credentials", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(init.redirect, "manual");
    return new Response(null, {
      status: 302,
      headers: { Location: "https://untrusted.example" },
    });
  });
  const res = await exchange();
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, "provider");
  assert.equal(fetch.mock.callCount(), 1);
});
test("reject missing token", async () =>
  assert.equal((await send("/protected")).status, 401));
test("reject unknown origin", async () =>
  assert.equal((await exchange("https://unknown.example")).status, 403));
test("rate limit", async () =>
  assert.equal(
    (
      await exchange(origin, {
        ...env,
        LIMIT_STANDARD_IP: { limit: async () => ({ success: false }) },
      })
    ).status,
    429,
  ));
test("no production dummy keys", async () =>
  assert.equal(
    (await exchange(origin, { ...env, TURNSTILE_SECRET: "1x0000000" })).status,
    503,
  ));
test("SDK coalesces, caches and refreshes", async (t) => {
  const f = mock(t, { token: "proof", expiresIn: 600 });
  const client = createAppCheck({
    issuer,
    appId,
    challenge: async () => "challenge",
  });
  await Promise.all([client.getToken(), client.getToken()]);
  assert.equal(await client.getToken(), "proof");
  assert.equal(f.mock.callCount(), 1);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 590000);
  await client.getToken();
  assert.equal(f.mock.callCount(), 2);
});
import { apiCheck, record } from "../packages/server/metrics.js";
import { summarize } from "../apps/admin/src/summary.js";
function collector() {
  const points = [];
  return {
    points,
    e: {
      ...env,
      METRICS_ENABLED: "true",
      METRICS: { writeDataPoint: (p) => points.push(p) },
    },
  };
}
test("metrics default off, labels restricted", () => {
  const { e, points } = collector();
  record({ ...e, METRICS_ENABLED: undefined }, "api", "missing");
  record(e, "api", "verified", "monitor", "/users/42");
  record(e, "issuer", "hello@example.com");
  assert.equal(points.length, 0);
});
test("no request metadata in events or extra IP sent to Siteverify", async (t) => {
  const { e, points } = collector();
  const f = mock(t, valid);
  const request = new Request(issuer + "/exchange?private=value", {
    method: "POST",
    headers: {
      origin,
      "Content-Type": "application/json",
      "Content-Length": "33",
      "CF-Connecting-IP": "192.0.2.1",
    },
    body: JSON.stringify({ appId, response: "hello" }),
  });
  const { token } = await (await worker.fetch(request, e)).json();
  assert.ok(token);
  assert.deepEqual(
    Object.keys(JSON.parse(f.mock.calls[0].arguments[1].body)).sort(),
    ["response", "secret"],
  );
  await send("/protected", { headers: { "X-App-Check": token } }, e);
  assert.deepEqual(
    points.map((p) => p.blobs),
    [
      ["issuer", "issued", "enforce", "route0", "site0"],
      ["api", "verified", "enforce", "route1", "site0"],
    ],
  );
});
test("only successful verification labels configured sites", async (t) => {
  const { e, points } = collector();
  e.METRICS_SITES = "true";
  mock(t, valid);
  await exchange(origin, e);
  await exchange("https://other.example", e);
  assert.deepEqual(
    points.map((p) => p.blobs[4]),
    ["site1", "site0"],
  );
});
test("failed writes do not change decisions", async () => {
  const e = {
    METRICS_ENABLED: "true",
    METRICS: {
      writeDataPoint() {
        throw Error();
      },
    },
  };
  const req = new Request(issuer);
  assert.equal((await apiCheck(null, e)(req)).allow, false);
  assert.equal((await apiCheck(null, e, { mode: "monitor" })(req)).allow, true);
  assert.throws(() => apiCheck(null, e, { mode: "typo" }));
});
test("monitor never returns claims on rejection", async () => {
  const { e, points } = collector();
  const req = new Request(issuer, { headers: { "X-App-Check": "bad" } });
  const result = await apiCheck(verifier(issuer, appId, keys), e, {
    mode: "monitor",
  })(req);
  assert.deepEqual(result, { allow: true, result: "invalid", claims: null });
  assert.equal(points[0].blobs[2], "monitor");
});
test("site breakdown maintains overall denominator", () => {
  const row = { blob1: "issuer", blob3: "enforce", blob4: "route0" };
  const rows = summarize([
    { ...row, blob2: "issued", blob5: "site1", events: "9" },
    { ...row, blob2: "challenge", blob5: "site0", events: "1" },
  ]);
  assert.equal(rows[0].success, "90.0%");
  assert.equal(rows[1].success, "—");
});

test("playground can be disabled without affecting issuer APIs", async (t) => {
  mock(t, valid);
  let settings = { playground: true, enabled: false };
  const e = {
    ...env,
    ASSETS: { fetch: async () => new Response("playground") },
    SETTINGS: { get: async () => settings },
  };
  assert.equal((await send("/", {}, e)).status, 200);
  assert.equal((await send("/sdk.js", {}, e)).status, 200);
  settings.playground = false;
  for (const path of ["/", "/index.html", "/sdk.js", "/protected"]) {
    assert.equal((await send(path, {}, e)).status, 404);
  }
  assert.equal(
    (await send("/config", { headers: { Origin: origin } }, e)).status,
    200,
  );
  assert.equal((await send("/.well-known/jwks.json", {}, e)).status, 200);
  assert.equal((await exchange(origin, e)).status, 200);
  const failed = {
    ...e,
    SETTINGS: {
      get: async () => {
        throw Error();
      },
    },
  };
  assert.equal((await send("/", {}, failed)).status, 404);
  assert.equal(
    (await send("/config", { headers: { Origin: origin } }, failed)).status,
    200,
  );
  assert.equal(
    (await send("/", {}, { ...env, PLAYGROUND_ENABLED: "false" })).status,
    404,
  );
  settings.playground = true;
  assert.equal((await send("/", {}, e)).status, 200);
});

test("a dedicated playground cannot exercise the production application's protected test route", async () => {
  const e = {
    ...env,
    PLAYGROUND_APP_ID: "playground",
    ASSETS: { fetch: async () => new Response("playground") },
  };
  const r = await send("/?appId=web", {}, e);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location"), issuer + "/?appId=playground");
  assert.equal((await send("/?appId=playground", {}, e)).status, 200);
  assert.equal((await send("/protected?appId=web", {}, e)).status, 403);
  assert.equal(
    (await send("/config", { headers: { Origin: origin } }, e)).status,
    200,
  );
  const invalid = { ...e, PLAYGROUND_APP_ID: "bad app" };
  assert.equal((await send("/", {}, invalid)).status, 503);
});

test("all supported algorithms issue and verify JWTs with public-only keys and pinned policies", async (t) => {
  mock(t, valid);
  for (const algorithm of ["RS256", "ML-DSA-44", "ML-DSA-65", "ML-DSA-87"]) {
    const key = await generateSigningKey(algorithm);
    const e = { ...env, SIGNING_KEY: JSON.stringify(key) };
    const response = await send("/.well-known/jwks.json", undefined, e);
    assert.equal(response.status, 200);
    const { keys: published } = await response.json();
    assert.deepEqual(published, [await publicKey(key)]);
    assert.equal(published[0].alg, algorithm);
    for (const privateField of ["d", "p", "q", "dp", "dq", "qi", "oth", "priv"])
      assert.ok(!(privateField in published[0]));
    const issued = await exchange(origin, e);
    assert.equal(issued.status, 200);
    const { token } = await issued.json();
    assert.equal(decodeProtectedHeader(token).alg, algorithm);
    const jwks = createLocalJWKSet({ keys: published });
    const verify = createRequestVerifier({
      issuer,
      appId,
      origins: [origin],
      keys: jwks,
      algorithms: [algorithm],
    });
    const request = new Request(origin + "/api", {
      headers: { "X-App-Check": token, Origin: origin },
    });
    assert.equal((await verify(request)).aud, appId);
    const wrong = algorithm === "RS256" ? "ML-DSA-44" : "RS256";
    await assert.rejects(
      createRequestVerifier({
        issuer,
        appId,
        origins: [origin],
        keys: jwks,
        algorithms: [wrong],
      })(request),
    );
    const checked = await send(
      "/protected",
      { headers: { "X-App-Check": token } },
      e,
    );
    assert.equal(checked.status, 200);
    const result = await checked.json();
    assert.deepEqual(result.signature, {
      algorithm,
      tokenBytes: Buffer.byteLength(token),
    });
    assert.ok(!JSON.stringify(result).includes(token));
    const rejected = await send(
      "/protected",
      { headers: { "X-App-Check": token + "x" } },
      e,
    );
    assert.equal(rejected.status, 401);
    assert.ok(!("signature" in (await rejected.json())));
  }
});
test("playground reports the verified older token algorithm during rotation", async (t) => {
  mock(t, valid);
  const { token } = await (await exchange()).json();
  const nextKey = await generateSigningKey("ML-DSA-44");
  const rotated = {
    ...env,
    SIGNING_KEY: JSON.stringify(nextKey),
    EXTRA_PUBLIC_KEY: JSON.stringify(
      await publicKey(JSON.parse(env.SIGNING_KEY)),
    ),
  };
  const oldResponse = await send(
    "/protected",
    { headers: { "X-App-Check": token } },
    rotated,
  );
  assert.equal(oldResponse.status, 200);
  assert.deepEqual((await oldResponse.json()).signature, {
    algorithm: "RS256",
    tokenBytes: Buffer.byteLength(token),
  });
  const { token: fresh } = await (await exchange(origin, rotated)).json();
  const newResponse = await send(
    "/protected",
    { headers: { "X-App-Check": fresh } },
    rotated,
  );
  assert.equal(newResponse.status, 200);
  assert.deepEqual((await newResponse.json()).signature, {
    algorithm: "ML-DSA-44",
    tokenBytes: Buffer.byteLength(fresh),
  });
});
test("valid legacy ES256 tokens are rejected even when their public keys are supplied", async (t) => {
  mock(t, valid);
  const pair = await generateKeyPair("ES256", { extractable: true });
  const key = await exportJWK(pair.privateKey);
  const publicJwk = await exportJWK(pair.publicKey);
  const token = await new SignJWT({ origin, provider: "turnstile" })
    .setProtectedHeader({ alg: "ES256", typ: "openclientcheck+jwt" })
    .setIssuer(issuer)
    .setAudience(appId)
    .setIssuedAt()
    .setExpirationTime("30s")
    .setJti("legacy")
    .sign(pair.privateKey);
  await assert.rejects(
    verifier(issuer, appId, createLocalJWKSet({ keys: [publicJwk] }))(token),
    { code: "ERR_JOSE_ALG_NOT_ALLOWED" },
  );
  assert.throws(
    () => verifier(issuer, appId, keys, { algorithms: ["ES256"] }),
    /Unsupported signing algorithm/,
  );
  assert.throws(
    () => verifier(issuer, appId, keys, { algorithms: [] }),
    /Unsupported signing algorithm/,
  );
  const e = { ...env, SIGNING_KEY: JSON.stringify(key) };
  assert.equal(
    (await send("/.well-known/jwks.json", undefined, e)).status,
    503,
  );
  assert.equal((await exchange(origin, e)).status, 503);
});
