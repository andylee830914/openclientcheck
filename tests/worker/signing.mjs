import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";
import { SIGNING_ALGORITHMS } from "../../packages/server/algorithms.js";
const worker = await unstable_dev("tests/worker/signing.js", {
  config: "tests/worker/wrangler.json",
  local: true,
  persist: false,
  logLevel: "error",
  experimental: { disableDevRegistry: true },
});
try {
  const response = await worker.fetch();
  assert.equal(response.status, 200, await response.clone().text());
  const result = await response.json();
  assert.deepEqual(
    result.map((row) => row.algorithm),
    SIGNING_ALGORITHMS,
  );
  assert.ok(result.every((row) => row.tokenBytes > 0));
  console.log("Workerd issuance, JWKS, verification and protected requests:");
  console.table(result);
} finally {
  await worker.stop();
}
