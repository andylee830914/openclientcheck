import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Local demo only. Exercises Kumo rendering and persistence in the Admin UI.
const server = await createServer({
  root: resolve("apps/admin"),
  configFile: false,
  server: { host: "127.0.0.1", port: 5201, strictPort: true },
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
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:5201");
    await page.getByRole("tab", { name: "Applications" }).click();
    // Wait for the async demo registry to settle.
    const selection = page.getByRole("combobox", { name: "Traffic profile" });
    await selection.waitFor();
    assert.match(await selection.innerText(), /Standard/);
    await selection.click();
    for (const [name, ip, app] of [
      ["Low", "120", "300"],
      ["Standard", "600", "1,200"],
      ["High", "1,500", "3,000"],
      ["Very High", "3,000", "6,000"],
      ["Maximum", "6,000", "12,000"],
    ]) {
      const option = page.getByRole("option", {
        name: new RegExp(
          "^" + name + " · " + ip + " / IP · " + app + " / app$",
        ),
      });
      await option.waitFor();
    }
    await page.getByRole("option", { name: /^Very High/ }).click();
    await page
      .getByLabel("App ID", { exact: true })
      .fill("test-" + viewport.width);
    await page
      .getByLabel("Allowed origins (comma-separated)")
      .fill("https://app.example");
    await page.getByRole("button", { name: "Register app" }).click();
    await page
      .getByText(
        "test-" + viewport.width + " · turnstile · 1800 sec · Very High",
        { exact: false },
      )
      .waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await selection.click();
    await page.getByRole("option", { name: /^Maximum/ }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page
      .getByText(
        "test-" + viewport.width + " · turnstile · 1800 sec · Maximum",
        { exact: false },
      )
      .waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "Admin traffic profile selection, save and reflow passed at " +
        viewport.width +
        "px.",
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
