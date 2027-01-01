import { publicKey } from "../apps/issuer/src/keys.js";
import assert from "node:assert/strict";
const origin = process.argv[2];
if (
  !/^https:\/\/openclientcheck-stg-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(
    origin ?? "",
  )
)
  throw Error(
    "Only a dedicated OpenClientCheck staging workers.dev origin is allowed",
  );
const request = (path, init) =>
  fetch(origin + path, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
const response = await request("/.well-known/jwks.json");
assert.equal(response.status, 200);
const { keys } = await response.json();
assert.ok(
  Array.isArray(keys) &&
    keys.length &&
    keys.every(
      (k) =>
        !["d", "p", "q", "dp", "dq", "qi", "priv"].some((field) => field in k),
    ),
);
for (const key of keys) assert.deepEqual(key, await publicKey(key));
const cfg = await request("/config?appId=staging-viewer");
assert.equal(cfg.status, 200);
const values = await cfg.json();
assert.equal(values.appId, "staging-viewer");
assert.equal(values.provider, "turnstile");
assert.ok(values.siteKey && !("secret" in values) && !("signingKey" in values));
assert.equal(values.metrics, false);
assert.equal((await request("/protected?appId=staging-viewer")).status, 401);
assert.equal((await request("/staging/compat")).status, 401);
assert.equal(
  (
    await request("/config?appId=staging-viewer", {
      headers: { Origin: "https://untrusted.example" },
    })
  ).status,
  403,
);
assert.equal(
  (
    await request("/exchange?appId=staging-viewer", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({
        appId: "staging-viewer",
        response: "invalid-staging-proof",
      }),
    })
  ).status,
  403,
);
console.log(
  "Staging preflight passed: public JWKS, safe config, unsigned and invalid proof rejection.",
);
console.log(
  "Complete positive verification and replay checks at " +
    origin +
    "/compat.html.",
);
