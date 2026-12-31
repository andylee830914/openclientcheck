import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { authenticate, handle } from "../apps/admin/worker.js";
import { withSettings } from "../packages/server/metrics.js";
const host = "https://admin.example";
const request = (path, opts) => new Request(host + path, opts);
const allow = async () => {};
test("admin UI and APIs reject unauthenticated access", async () => {
  for (const path of [
    "/",
    "/assets/app.js",
    "/api/settings",
    "/api/stats?range=24h",
  ])
    assert.equal((await handle(request(path), {})).status, 403);
});
test("authorized Admin preserves asset body, status and MIME type", async () => {
  for (const [path, body, status, mime] of [
    ["/", "<html>Admin</html>", 200, "text/html"],
    ["/assets/app.js", "export default 1;", 200, "text/javascript"],
    ["/missing", "Not found", 404, "text/plain"],
    ["/assets/app.css", null, 304, "text/css"],
  ]) {
    const e = {
      UI: {
        fetch: async () =>
          new Response(body, { status, headers: { "Content-Type": mime } }),
      },
    };
    const r = await handle(request(path), e, allow);
    assert.equal(r.status, status);
    assert.equal(r.headers.get("Content-Type"), mime);
    assert.equal(r.headers.get("Cache-Control"), "private, no-store");
    assert.match(
      r.headers.get("Content-Security-Policy"),
      /frame-ancestors 'none'/,
    );
    assert.equal(await r.text(), body ?? "");
  }
});
test("Access checks issuer and audience", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const e = {
    ACCESS_ISSUER: "https://test.cloudflareaccess.com",
    ACCESS_AUD: "dashboard",
  };
  const token = await new SignJWT({ email: "test@example.org" })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(e.ACCESS_ISSUER)
    .setAudience(e.ACCESS_AUD)
    .setSubject("user")
    .setExpirationTime("2m")
    .sign(privateKey);
  const req = request("/", { headers: { "Cf-Access-Jwt-Assertion": token } });
  await authenticate(req, e, publicKey);
  await assert.rejects(
    authenticate(req, { ...e, ACCESS_AUD: "other" }, publicKey),
  );
});
test("reject arbitrary SQL ranges and return only aggregated rows", async (t) => {
  const e = { CF_ACCOUNT_ID: "a".repeat(32), CF_ANALYTICS_TOKEN: "test" };
  const f = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [] }),
  );
  assert.equal(
    (await handle(request("/api/stats?range=custom"), e, allow)).status,
    400,
  );
  for (const range of ["1h", "24h", "7d"]) {
    const r = await handle(request("/api/stats?range=" + range), e, allow);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control"), /no-store/);
  }
  assert.equal(f.mock.callCount(), 3);
});
test("settings reject cross-origin writes and opt in explicitly", async () => {
  let current;
  const e = {
    SETTINGS: {
      put: async (k, v) => {
        current = JSON.parse(v);
      },
      get: async () => current,
    },
  };
  const send = (origin, enabled, sites, playground) =>
    handle(
      request("/api/settings", {
        method: "PUT",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, sites, playground }),
      }),
      e,
      allow,
    );
  assert.equal((await withSettings(e)).METRICS_ENABLED, "false");
  assert.equal((await send("https://other.example", true, false)).status, 403);
  assert.equal((await send(host, false, true)).status, 400);
  assert.equal((await send(host, true, false)).status, 200);
  assert.equal((await withSettings(e)).METRICS_ENABLED, "true");
  assert.equal((await send(host, true, false, "false")).status, 400);
  assert.equal((await send(host, true, false, false)).status, 200);
  assert.equal(current.playground, false);
  assert.equal((await send(host, true, true)).status, 200);
  assert.equal(current.playground, false);
  assert.deepEqual(
    await (await handle(request("/api/settings"), e, allow)).json(),
    { enabled: true, sites: true, playground: false, editable: true },
  );
  assert.equal(
    (
      await withSettings({
        SETTINGS: {
          get: async () => {
            throw Error();
          },
        },
      })
    ).METRICS_ENABLED,
    "false",
  );
});
