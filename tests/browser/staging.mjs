import { allowLimits } from "../helpers/limit-fixture.js";
// Local, offline browser compatibility check. Every request is intercepted;
// the issuer and verifier are real code, while Turnstile and D1 are fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { generateKeyPair, exportJWK } from "jose";
import staging from "../../examples/staging/worker.js";
import { stagingPlan } from "../../scripts/staging-plan.js";

const dist = resolve("examples/staging/dist");
if (!existsSync(resolve(dist, "compat.html")))
  throw Error("Run npm run staging:build first");
const fixture = {
  accountId: "a".repeat(32),
  subdomain: "fixture",
  label: "browser-test",
};
const browser = await chromium.launch(
  process.env.CHROMIUM_EXECUTABLE
    ? {
        executablePath: process.env.CHROMIUM_EXECUTABLE,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      }
    : {},
);
const originalFetch = globalThis.fetch;
try {
  for (const mode of ["simple", "managed"]) {
    const p = stagingPlan({
      ...fixture,
      mode,
      ...(mode === "managed"
        ? { dbId: "11111111-1111-4111-8111-111111111111" }
        : {}),
    });
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync("deploy/migrations/registry/0001_apps.sql", "utf8"));
    db.exec(readFileSync("deploy/migrations/registry/0002_policies.sql", "utf8"));
    db.exec(readFileSync("deploy/migrations/registry/0003_installation.sql", "utf8"));
    db.exec(readFileSync("deploy/migrations/registry/0004_traffic_profiles.sql", "utf8"));
    if (p.seedSql) db.exec(p.seedSql);
    const env = {
      ...p.config.vars,
      SIGNING_KEY: JSON.stringify(
        await exportJWK(
          (await generateKeyPair("RS256", { extractable: true })).privateKey,
        ),
      ),
      TURNSTILE_SECRET: "mock-private",
      SITE_KEY: "mock-public",
      ...allowLimits(),
      LIMIT_STAGING: { limit: async () => ({ success: true }) },
      ASSETS: {
        fetch: async (request) => {
          const path = resolve(dist, "." + new URL(request.url).pathname);
          if (!path.startsWith(dist + "/") || !existsSync(path))
            return new Response(null, { status: 404 });
          const type =
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".css": "text/css",
            }[extname(path)] || "application/octet-stream";
          return new Response(readFileSync(path), {
            headers: { "Content-Type": type },
          });
        },
      },
      ...(mode === "managed"
        ? {
            APP_CREDENTIALS: JSON.stringify({
              "staging-viewer": {
                siteKey: "mock-public",
                secret: "mock-private",
              },
            }),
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
          }
        : {}),
    };
    globalThis.fetch = async (url) => {
      assert.equal(
        url,
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      );
      return Response.json({
        success: true,
        hostname: new URL(p.origin).hostname,
        action: "openclientcheck",
      });
    };
    const context = await browser.newContext();
    const page = await context.newPage();
    let exchanges = 0;
    try {
      await page.route("**/*", async (route) => {
        const r = route.request(),
          url = new URL(r.url());
        if (
          url.origin === "https://challenges.cloudflare.com" &&
          url.pathname === "/turnstile/v0/api.js"
        ) {
          return route.fulfill({
            body: 'window.turnstile={render(target,opts){queueMicrotask(()=>opts.callback("fixture-proof"));return 1},remove(){}};',
            contentType: "text/javascript",
          });
        }
        if (url.origin !== p.origin) return route.abort();
        if (url.pathname === "/exchange" && r.method() === "POST") exchanges++;
        const response = await staging.fetch(
          new Request(url, {
            method: r.method(),
            headers: await r.allHeaders(),
            body: r.postData() ?? undefined,
          }),
          env,
        );
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      });
      const waitText = async (value) => {
        await page.waitForFunction(
          (text) =>
            document.querySelector("#result")?.textContent.includes(text),
          value,
          { timeout: 15000 },
        );
      };
      await page.goto(p.origin + "/compat.html");
      await page.locator("#regular").click();
      await waitText("Same reusable proof: yes");
      assert.equal(exchanges, 1);
      await page.reload();
      await page.locator("#regular").click();
      await waitText("Same reusable proof: yes");
      assert.equal(exchanges, 1);
      await page.locator("#refresh").click();
      await waitText("New proof: yes");
      assert.equal(exchanges, 2);
      if (mode === "managed") {
        await page.locator("#limited").click();
        await waitText("Second use: HTTP 401 (replayed)");
        assert.equal(exchanges, 3);
      } else assert.equal(await page.locator("#limited").isDisabled(), true);
      console.log(
        mode +
          ": Firebase SDK, staging-only header, cache, forced renewal" +
          (mode === "managed" ? ", replay rejection" : "") +
          " passed",
      );
    } finally {
      await context.close();
      db.close();
    }
  }
} finally {
  globalThis.fetch = originalFetch;
  await browser.close();
}
