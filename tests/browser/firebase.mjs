import { allowLimits } from "../helpers/limit-fixture.js";
import { chromium } from "playwright";
import { createServer } from "vite";
import { createLocalJWKSet, decodeProtectedHeader } from "jose";
import { generateSigningKey } from "../../apps/issuer/src/keys.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import worker from "../../apps/issuer/src/worker.js";
import { createRequestVerifier } from "@openclientcheck/server";
const origin = "http://127.0.0.1:5199",
  issuer = "https://check.example",
  appId = "viewer";
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("deploy/migrations/registry/0001_apps.sql", "utf8"));
db.exec(readFileSync("deploy/migrations/registry/0002_policies.sql", "utf8"));
db.exec(
  readFileSync("deploy/migrations/registry/0003_installation.sql", "utf8"),
);
db.exec(
  readFileSync("deploy/migrations/registry/0004_traffic_profiles.sql", "utf8"),
);
db.prepare("INSERT INTO apps(id,origins,enabled,debug) VALUES(?,?,1,0)").run(
  appId,
  origin,
);
const algorithm = process.env.SIGNING_ALGORITHM ?? "RS256";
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
  SIGNING_KEY: JSON.stringify(await generateSigningKey(algorithm)),
  ...allowLimits(),
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) =>
  String(url).startsWith(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  )
    ? Response.json({
        success: true,
        hostname: "127.0.0.1",
        action: "openclientcheck",
      })
    : originalFetch(url, opts);
const keys = createLocalJWKSet(
  await (
    await worker.fetch(new Request(issuer + "/.well-known/jwks.json"), env)
  ).json(),
);
const verify = createRequestVerifier({
  issuer,
  appId,
  origins: [origin],
  keys,
});
const limited = createRequestVerifier({
  issuer,
  appId,
  origins: [origin],
  keys,
  limited: { db: env.DB, action: "notes.generate" },
});
const req = (token) =>
  new Request(origin + "/api", {
    headers: { "X-App-Check": token, Origin: origin },
  });
let exchanges = 0,
  config = 0;
const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch(
    process.env.CHROMIUM_EXECUTABLE
      ? {
          executablePath: process.env.CHROMIUM_EXECUTABLE,
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        }
      : {},
  );
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("PAGE ERROR", e));
  await page.route(issuer + "/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (req.method() === "POST" && path === "/exchange") exchanges++;
    if (req.method() === "GET" && path === "/config") config++;
    const response = await worker.fetch(
      new Request(req.url(), {
        method: req.method(),
        headers: await req.allHeaders(),
        body: req.postData() ?? undefined,
      }),
      env,
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(issuer + "/") || url.startsWith(origin + "/"))
      return route.fallback();
    return route.abort();
  });
  await page.goto(origin + "/tests/browser/firebase.html");
  await page.waitForFunction(() => !!window.sdk);
  const first = await page.evaluate(() => sdk.get(false));
  assert.equal(decodeProtectedHeader(first.token).alg, algorithm);
  assert.equal((await verify(req(first.token))).aud, appId);
  assert.equal((await page.evaluate(() => sdk.get(false))).token, first.token);
  assert.equal(exchanges, 1);
  await page.reload();
  await page.waitForFunction(() => !!window.sdk);
  const persisted = await page.evaluate(() => sdk.get(false));
  assert.equal(persisted.token, first.token);
  assert.equal(exchanges, 1);
  const renewed = await page.evaluate(() => sdk.get(true));
  assert.notEqual(renewed.token, first.token);
  assert.equal(exchanges, 2);
  const one = await page.evaluate(() => sdk.limited("notes.generate"));
  assert.equal((await limited(req(one.token))).action, "notes.generate");
  await assert.rejects(limited(req(one.token)), { code: "REPLAY" });
  assert.equal(
    (await page.evaluate(() => sdk.get(false))).token,
    renewed.token,
  );
  console.log(
    JSON.stringify({
      sdk: "Firebase 13.5.0",
      algorithm,
      browser: "Chromium",
      signedTokens: "real Worker",
      challenge: "mock Turnstile",
      storage: "IndexedDB reload retained token",
      config,
      exchanges,
      replay: "rejected",
      results: "all passed",
    }),
  );
} finally {
  await browser?.close();
  await server.close();
  db.close();
  globalThis.fetch = originalFetch;
}
