import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from "jose";
import worker from "../worker.js";
import { verifier } from "../verify.js";
import { createAppCheck } from "../public/sdk.js";
const issuer = "https://check.example",
  origin = "https://app.example",
  appId = "web";
const { privateKey } = await generateKeyPair("ES256", { extractable: true });
const env = {
  ISSUER: issuer,
  ORIGINS: origin,
  APP_ID: appId,
  SITE_KEY: "public",
  TURNSTILE_SECRET: "mock",
  SIGNING_KEY: JSON.stringify(await exportJWK(privateKey)),
  LIMIT: { limit: async () => ({ success: true }) },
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
const valid = { success: true, hostname: "app.example", action: "edgecheck" };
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
    .setProtectedHeader({ alg: "ES256", typ: "edgecheck+jwt" })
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
test("reject missing token", async () =>
  assert.equal((await send("/protected")).status, 401));
test("reject unknown origin", async () =>
  assert.equal((await exchange("https://unknown.example")).status, 403));
test("rate limit", async () =>
  assert.equal(
    (
      await exchange(origin, {
        ...env,
        LIMIT: { limit: async () => ({ success: false }) },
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
  t.mock.method(Date, "now", () => now + 550000);
  await client.getToken();
  assert.equal(f.mock.callCount(), 2);
});
