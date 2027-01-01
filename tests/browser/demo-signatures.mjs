// Offline browser regression: real issuer/SDK/verification, fixture Turnstile.
// Build the docs with DOCS_SITE_URL=https://openclientcheck.andylee.tw first.
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, extname } from "node:path";
import { chromium } from "playwright";
import worker from "../../apps/issuer/src/worker.js";
import { generateSigningKey } from "../../apps/issuer/src/keys.js";
import { allowLimits } from "../helpers/limit-fixture.js";
const docs = "https://openclientcheck.andylee.tw";
const issuer = "https://openclientcheck-demo.andylee.tw";
const build = resolve("apps/docs/dist");
const publicDir = resolve("apps/issuer/public");
assert.ok(existsSync(resolve(build, "index.html")), "Build docs first");
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};
const originalFetch = globalThis.fetch;
let expectedOrigin;
globalThis.fetch = async (url) => {
  assert.equal(
    String(url),
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  );
  return Response.json({
    success: true,
    hostname: new URL(expectedOrigin).hostname,
    action: "openclientcheck",
  });
};
const browser = await chromium.launch(
  process.env.CHROMIUM_EXECUTABLE
    ? {
        executablePath: process.env.CHROMIUM_EXECUTABLE,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      }
    : {},
);
try {
  for (const surface of ["homepage", "playground"]) {
    for (const algorithm of ["RS256", "ML-DSA-44"]) {
      expectedOrigin = surface === "homepage" ? docs : issuer;
      const env = {
        ISSUER: issuer,
        APP_ID: "public-demo",
        ORIGINS: `${docs},${issuer}`,
        SITE_KEY: "fixture-public",
        TURNSTILE_SECRET: "fixture-private",
        SIGNING_KEY: JSON.stringify(await generateSigningKey(algorithm)),
        AUTO_REFRESH: "false",
        ...allowLimits(),
      };
      for (const width of [390, 1280]) {
        const context = await browser.newContext({
          viewport: { width, height: 1000 },
        });
        const page = await context.newPage();
        let issuedToken,
          exchanges = 0,
          protectedRequests = 0;
        const ensureHidden = async (selector) =>
          assert.equal(await page.locator(selector).isVisible(), false);
        try {
          await page.route("**/*", async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (
              url.origin === "https://challenges.cloudflare.com" &&
              url.pathname === "/turnstile/v0/api.js"
            )
              return route.fulfill({
                contentType: "application/javascript",
                body: 'window.turnstile={render(target,opts){queueMicrotask(()=>opts.callback("fixture-proof"));return 1},remove(){}};',
              });
            if (
              url.origin === docs ||
              (url.origin === issuer && ["/", "/sdk.js"].includes(url.pathname))
            ) {
              const dir = url.origin === docs ? build : publicDir;
              let file = resolve(dir, "." + url.pathname);
              if (existsSync(file) && statSync(file).isDirectory())
                file = resolve(file, "index.html");
              if (!file.startsWith(dir + "/") || !existsSync(file))
                return route.abort();
              return route.fulfill({
                body: readFileSync(file),
                contentType: types[extname(file)] || "application/octet-stream",
              });
            }
            if (url.origin !== issuer) return route.abort();
            const response = await worker.fetch(
              new Request(url, {
                method: req.method(),
                headers: await req.allHeaders(),
                body: req.postData() ?? undefined,
              }),
              env,
            );
            const body = await response.text();
            if (url.pathname === "/exchange" && req.method() === "POST") {
              assert.equal(response.status, 200);
              issuedToken = JSON.parse(body).token;
              exchanges++;
            }
            if (url.pathname === "/protected" && req.method() === "GET")
              protectedRequests++;
            return route.fulfill({
              status: response.status,
              headers: Object.fromEntries(response.headers),
              body,
            });
          });
          await page.goto(expectedOrigin + "/");
          const verify = page.locator(
            surface === "homepage" ? "[data-action=verified]" : "#check",
          );
          const skip = page.locator(
            surface === "homepage" ? "[data-action=unverified]" : "#skip",
          );
          await verify.waitFor();
          await ensureHidden("[data-signature]");
          assert.equal(exchanges, 0);
          assert.equal(protectedRequests, 0);
          await verify.click();
          await page.locator("[data-signature]").waitFor({ state: "visible" });
          assert.equal(
            await page.locator("[data-signature-algorithm]").textContent(),
            algorithm,
          );
          assert.equal(
            await page.locator("[data-signature-quantum]").isVisible(),
            algorithm.startsWith("ML-DSA-"),
          );
          assert.equal(
            await page.locator("[data-signature-size]").textContent(),
            new Intl.NumberFormat("en-US").format(
              Buffer.byteLength(issuedToken),
            ),
          );
          assert.ok(
            !(await page.locator("body").innerText()).includes(issuedToken),
          );
          const bounds = await page.locator("[data-signature]").boundingBox();
          assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
          assert.equal(exchanges, 1);
          assert.equal(protectedRequests, 1);
          if (process.env.DEMO_SCREENSHOT_DIR && algorithm === "ML-DSA-44") {
            const target = page.locator(
              surface === "homepage" ? "[data-occ-live-demo]" : "section",
            );
            await target.screenshot({
              path: resolve(
                process.env.DEMO_SCREENSHOT_DIR,
                `${surface}-${width}.png`,
              ),
              animations: "disabled",
            });
          }
          await skip.click();
          await page
            .getByText("HTTP 401 · Unverified request rejected", {
              exact: true,
            })
            .waitFor();
          await ensureHidden("[data-signature]");
          assert.equal(exchanges, 1);
          assert.equal(protectedRequests, 2);
          console.log(
            `${surface} ${algorithm} ${width}px: verified signature, actual byte count, badge and stale-state reset passed`,
          );
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  globalThis.fetch = originalFetch;
  await browser.close();
}
