import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const origin = "http://127.0.0.1:5202";
const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 5202, strictPort: true },
});
await server.listen();
let browser;
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenClientCheck verification preview</title>
<style>body{margin:0;background:#f5f7fa;color:#202733;font:16px system-ui,sans-serif}main{max-width:600px;margin:48px auto;padding:24px}button{font:inherit;cursor:pointer}#start{padding:10px 18px;background:#2457d6;color:white;border:0;border-radius:8px}
.mock-widget{display:flex;align-items:center;gap:12px;box-sizing:border-box;background:#fafafa;color:#212121;border:1px solid #bcbfc4;border-radius:3px;padding:12px;width:300px;height:65px;font:14px Arial,sans-serif}
.mock-widget input[type=button]{appearance:none;width:26px;height:26px;border:2px solid #93979c;border-radius:4px;background:white;cursor:pointer;flex:none}
.mock-widget .brand{margin-left:auto;display:grid;text-align:center;font-size:8px}.mock-widget .cloud{font-weight:bold;color:#f48120;font-size:23px;line-height:22px}.mock-widget.compact{width:150px;height:140px;display:grid;align-content:center;justify-items:center;gap:8px}
.mock-widget.compact .brand{margin:0}
</style></head><body><main><h1>Application</h1><p>Continue to the protected service.</p><button id="start">Continue</button><div id="custom"></div><p role="status" id="result"></p></main>
<script type="module">
import {createClientCheck} from '/packages/web/index.js';
let renders=0, removals=0, mode="interactive", entries=new Map();
window.mock = {
  options:null, active:0,
  activate(){this.options["before-interactive-callback"]?.(); entries.get(renders).hidden=false},
  solve(){this.options["after-interactive-callback"]?.();this.options.callback("test-proof")},
  get renders(){return renders}, get removals(){return removals},
};
window.turnstile={
  render(target,opts){
    if(typeof target==="string") target=document.querySelector(target);
    const id=++renders;mock.active++;mock.options=opts;
    const widget=document.createElement("div");widget.className="mock-widget "+(opts.size==="compact"?"compact":"");
    widget.innerHTML='<input type="button" aria-label="Verify you are human"><span>Verify you are human</span><span class="brand"><svg aria-hidden="true" width="32" height="19" viewBox="0 0 32 19" fill="#f48120"><circle cx="13" cy="10" r="7"/><circle cx="21" cy="8" r="8"/><rect x="5" y="11" width="25" height="6" rx="3"/></svg><b>CLOUDFLARE</b><span>Privacy · Terms</span></span>';
    widget.hidden=opts.appearance==="interaction-only";
    // Hidden widgets should not take visible space in this mock.
    widget.style.display=widget.hidden?"none":"";
    mock.activate=()=>{opts["before-interactive-callback"]?.();widget.hidden=false;widget.style.display=""};
    widget.querySelector("input").onclick=()=>mock.solve();
    entries.set(id,widget);target.append(widget);
    if(mode==="automatic") queueMicrotask(()=>opts.callback("test-proof"));
    return id;
  },
  remove(id){const widget=entries.get(id);if(widget){widget.remove();entries.delete(id);mock.active--;removals++;}},
};
window.make=(custom=false,appearance,autoRefresh)=>createClientCheck({issuer:location.origin,appId:"viewer",siteKey:"test",isTokenAutoRefreshEnabled:autoRefresh,...(custom?{container:"#custom",appearance}: {})});
window.configure=(kind,custom=false,appearance,autoRefresh)=>{window.client?.stop();mode=kind;window.client=make(custom,appearance,autoRefresh);document.getElementById("result").textContent=""};
window.configure("interactive");
document.getElementById("start").onclick=()=>{
  document.getElementById("result").textContent="Waiting";
  client.getToken(true).then(()=>document.getElementById("result").textContent="Allowed",error=>document.getElementById("result").textContent=error.name+": "+error.message);
};
window.ready=true;
</script></body></html>`;

try {
  browser = await chromium.launch(
    process.env.CHROMIUM_EXECUTABLE
      ? {
          executablePath: process.env.CHROMIUM_EXECUTABLE,
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        }
      : {},
  );
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
    { width: 320, height: 620 },
  ]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    let requests = 0,
      pending,
      mode = "ok",
      hold = false;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(origin + "/overlay-fixture", (route) =>
      route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
    );
    await page.route(origin + "/exchange?*", async (route) => {
      requests++;
      if (hold)
        await new Promise((resolve) => {
          pending = resolve;
        });
      const result =
        mode === "rate"
          ? {
              status: 429,
              headers: { "Retry-After": "60" },
              json: { error: "rate_limit" },
            }
          : { status: 200, json: { token: "test-token", expiresIn: 1800 } };
      await route.fulfill(result).catch(() => {});
    });
    await page.goto(origin + "/overlay-fixture");
    await page.waitForFunction(() => window.ready);
    // Automatic pass: no visible overlay, no layout shift and one exchange.
    await page.evaluate(() => configure("automatic"));
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Allowed", { exact: true }).waitFor();
    assert.equal(await page.locator("dialog").count(), 0);
    assert.equal(requests, 1);
    // Interactive: hidden before the callback, native modal only after it.
    await page.evaluate(() => configure("interactive"));
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForFunction(() => mock.active === 1);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.equal(await page.locator("dialog").isVisible(), false);
    assert.equal(requests, 1);
    await page.evaluate(() => mock.activate());
    const dialog = page.getByRole("dialog", { name: "Security check" });
    await dialog.waitFor();
    assert.equal(await dialog.evaluate((el) => el.matches(":modal")), true);
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent),
      "Security check",
    );
    assert.equal(
      await page.evaluate(() => mock.options.appearance),
      "interaction-only",
    );
    assert.equal(
      await page.evaluate(() => mock.options.size),
      viewport.width < 380 ? "compact" : "normal",
    );
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    if (process.env.OVERLAY_PREVIEW_DIR && viewport.width !== 320) {
      mkdirSync(process.env.OVERLAY_PREVIEW_DIR, { recursive: true });
      await page.screenshot({
        path:
          process.env.OVERLAY_PREVIEW_DIR +
          "/overlay-" +
          viewport.width +
          ".png",
      });
    }
    hold = true;
    await dialog.getByRole("button", { name: "Verify you are human" }).click();
    await dialog.getByText("Verifying…", { exact: true }).waitFor();
    await page.waitForFunction(() => mock.active === 0);
    assert.equal(await dialog.isVisible(), true);
    for (let i = 0; !pending && i < 300; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(pending, "Exchange reached the issuer");
    pending();
    pending = undefined;
    hold = false;
    await page.getByText("Allowed", { exact: true }).waitFor();
    assert.equal(await page.locator("dialog").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), "start");
    assert.equal(requests, 2);
    // Cancellation removes the widget without sending an exchange.
    await page.evaluate(() => configure("interactive"));
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForFunction(() => mock.active === 1);
    await page.evaluate(() => mock.activate());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByText(/AbortError: Verification canceled/).waitFor();
    assert.equal(requests, 2);
    assert.equal(await page.locator("dialog").count(), 0);
    // Failure, including a 429, must not leave a modal blocking the application.
    await page.evaluate(() => configure("interactive"));
    mode = "rate";
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForFunction(() => mock.active === 1);
    await page.evaluate(() => mock.activate());
    await dialog.getByRole("button", { name: "Verify you are human" }).click();
    await page
      .getByText(/ClientCheckRetryError: Exchange rate limited/)
      .waitFor();
    assert.equal(await page.locator("dialog").count(), 0);
    assert.equal(requests, 3);
    // A developer-provided container uses the genuine widget inline.
    mode = "ok";
    await page.evaluate(() => configure("interactive", true, "always"));
    await page.getByRole("button", { name: "Continue" }).click();
    await page
      .locator("#custom")
      .getByRole("button", { name: "Verify you are human" })
      .click();
    await page.getByText("Allowed", { exact: true }).waitFor();
    assert.equal(requests, 4);
    assert.equal(await page.locator("dialog").count(), 0);
    if (viewport.width === 1280) {
      // Cancel after proof but before the JWT. Do not allow a protected action.
      await page.evaluate(() => configure("interactive"));
      hold = true;
      await page.getByRole("button", { name: "Continue" }).click();
      await page.waitForFunction(() => mock.active === 1);
      await page.evaluate(() => mock.activate());
      await dialog
        .getByRole("button", { name: "Verify you are human" })
        .click();
      await dialog.getByText("Verifying…", { exact: true }).waitFor();
      for (let i = 0; !pending && i < 300; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(pending);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await page.getByText(/AbortError: Verification canceled/).waitFor();
      pending();
      pending = undefined;
      hold = false;
      assert.equal(await page.locator("dialog").count(), 0);
      await page.evaluate(() => configure("interactive"));
      await page.getByRole("button", { name: "Continue" }).click();
      await page.waitForFunction(() => mock.active === 1);
      await page.evaluate(() => mock.activate());
      await page.evaluate(() => client.stop());
      await page.getByText(/AbortError: Verification canceled/).waitFor();
      assert.equal(await page.locator("dialog").count(), 0);
      assert.equal(requests, 5);
      // Two independent clients cannot mount competing modals.
      await page.evaluate(() => {
        configure("interactive");
        window.concurrentDone = false;
        Promise.all([make().getToken(), make().getToken()]).then(
          () => (window.concurrentDone = true),
        );
      });
      await page.waitForFunction(() => mock.active === 1);
      await page.evaluate(() => mock.activate());
      const before = await page.evaluate(() => mock.renders);
      hold = true;
      await dialog
        .getByRole("button", { name: "Verify you are human" })
        .click();
      for (let i = 0; !pending && i < 300; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(pending);
      assert.equal(await page.evaluate(() => mock.renders), before);
      pending();
      pending = undefined;
      hold = false;
      await page.waitForFunction((count) => mock.renders === count + 1, before);
      await page.evaluate(() => mock.activate());
      await dialog
        .getByRole("button", { name: "Verify you are human" })
        .click();
      await page.waitForFunction(() => window.concurrentDone);
      assert.equal(await page.locator("dialog").count(), 0);
      assert.equal(requests, 7);
    }
    // Explicit startup verification uses the same managed overlay without a
    // user clicking Continue. The first protected API shares the exchange.
    const beforeStartup = requests;
    await page.evaluate(() => configure("interactive", false, undefined, true));
    await page.waitForFunction(() => mock.active === 1);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.equal(requests, beforeStartup);
    await page.evaluate(() => {
      window.startupToken = client.getToken();
      mock.activate();
    });
    await dialog.getByRole("button", { name: "Verify you are human" }).click();
    assert.equal(await page.evaluate(() => window.startupToken), "test-token");
    assert.equal(await page.evaluate(() => client.getToken()), "test-token");
    assert.equal(requests, beforeStartup + 1);
    assert.equal(await page.locator("dialog").count(), 0);
    await page.evaluate(() => client.stop());
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "Verification overlay: auto, interactive, JWT wait, cancel, rate-limit cleanup and custom container passed at " +
        viewport.width +
        "px.",
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
