import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

// Local demo only. Exercises Kumo rendering and persistence in the Admin UI.
const server = await createServer({
  root: resolve("apps/admin"),
  configFile: resolve("apps/admin/vite.config.js"),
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
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 500 });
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
    assert.deepEqual(
      await page.getByRole("option").allTextContents(),
      ["Low · 120 / IP · 300 / app", "Standard · 600 / IP · 1,200 / app",
        "High · 1,500 / IP · 3,000 / app", "Very High · 3,000 / IP · 6,000 / app",
        "Maximum · 6,000 / IP · 12,000 / app"],
    );
    await page.getByRole("option", { name: /^Very High/ }).click();
    await page
      .getByLabel("App ID", { exact: true })
      .fill("test-" + viewport.width);
    const origin = page.getByRole("textbox", { name: "Allowed website origins" });
    await origin.fill("https://app.example");
    await origin.press("Enter");
    await origin.evaluate((node) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "https://app.example,https://second.example\nhttps://remove.example");
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await page.getByRole("button", { name: "Remove https://remove.example" }).click();
    assert.equal(await page.getByRole("button", { name: "Remove https://app.example" }).count(), 1);
    await origin.fill("https://bad.example/path");
    await origin.press("Enter");
    assert.equal(await origin.getAttribute("aria-invalid"), "true");
    await page.getByRole("button", { name: "Register app" }).click();
    assert.equal(await page.getByText("No apps registered.").count(), 1);
    await origin.fill("https://third.example");
    // A pending valid origin must be included when the form is submitted.
    const submit = page.getByRole("button", { name: "Register app" });
    if (viewport.width < 500) await submit.tap();
    else await submit.click();
    await page
      .getByText(
        "test-" + viewport.width + " · turnstile · 1800 sec · Very High",
        { exact: false },
      )
      .waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Remove https://app.example" }).waitFor();
    await page.getByRole("button", { name: "Remove https://second.example" }).waitFor();
    await page.getByRole("button", { name: "Remove https://third.example" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Remove https://remove.example" }).count(), 0);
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
    // The real Kumo key management screen can stage a post-quantum key
    // without changing the active signing algorithm until confirmation.
    await page.getByRole("tab", { name: "Keys", exact: true }).click();
    const algorithm = page.getByRole("combobox", { name: "Signing algorithm" });
    await algorithm.waitFor();
    assert.match(await algorithm.innerText(), /RS256/);
    const prepare = page.getByRole("button", { name: "Prepare new key" });
    const selectorBox = await algorithm.boundingBox();
    const actionBox = await prepare.boundingBox();
    if (viewport.width >= 640) {
      assert.ok(actionBox.x >= selectorBox.x + selectorBox.width + 8,
        "Desktop action must sit to the right with a gap.");
      assert.ok(Math.abs(actionBox.y + actionBox.height - selectorBox.y - selectorBox.height) <= 2,
        "Align the button with the select trigger, not its label.");
    } else {
      assert.ok(actionBox.y >= selectorBox.y + selectorBox.height + 8,
        "Mobile controls must stack with a visible gap.");
    }
    assert.ok(actionBox.x + actionBox.width <= viewport.width);
    await algorithm.click();
    await page.getByRole("option", { name: /ML-DSA-44/ }).click();
    await page.getByRole("button", { name: "Prepare new key" }).click();
    await page
      .getByRole("dialog")
      .getByText(/Selected algorithm: ML-DSA-44/)
      .waitFor();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm" })
      .click();
    await page.getByRole("button", { name: "Activate new key" }).waitFor();
    await page.getByRole("button", { name: "Activate new key" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm" })
      .click();
    await page.getByRole("button", { name: "Retire old public key" }).waitFor();
    await page.getByRole("button", { name: "Retire old public key" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm" })
      .click();
    await algorithm.waitFor();
    assert.match(await algorithm.innerText(), /ML-DSA-44/);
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
  // Kumo's theme attribute must take precedence over the OS preference.
  // The grid must not stretch short segmented controls into empty tracks.
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      colorScheme: "light",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:5201");
    const checkTabs = async () => {
      const layout = await page.evaluate(() =>
        [...document.querySelectorAll('[role="tablist"]')].map((list) => {
          const root = list.parentElement;
          const tabs = [...list.querySelectorAll('[role="tab"]')];
          const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
          return {
            labels: tabs.map((tab) => tab.textContent),
            width: root.getBoundingClientRect().width,
            natural:
              tabs.reduce(
                (sum, tab) => sum + tab.getBoundingClientRect().width,
                0,
              ) +
              gap * Math.max(0, tabs.length - 1),
            viewport: innerWidth,
          };
        }),
      );
      for (const t of layout) {
        assert.ok(
          t.width <= t.natural + 4,
          `Stretched tabs: ${t.labels.join(", ")} (${t.width} > ${t.natural})`,
        );
        assert.ok(
          t.width <= t.viewport,
          `Tabs exceed viewport: ${t.labels.join(", ")}`,
        );
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    };
    await page.getByRole("tab", { name: "API verification" }).waitFor();
    await checkTabs();
    await page.getByRole("tab", { name: "Applications" }).click();
    const checked = page.getByRole("switch", { name: "Enable app" });
    const unchecked = page.getByRole("switch", { name: "Allow debug tokens" });
    await checked.waitFor();
    const fieldStyle = (name) =>
      page.getByText(name, { exact: true }).evaluate((element) => ({
        size: getComputedStyle(element).fontSize,
        weight: getComputedStyle(element).fontWeight,
      }));
    const appIdStyle = await fieldStyle("App ID");
    assert.deepEqual(await fieldStyle("Verification provider"), appIdStyle);
    assert.deepEqual(await fieldStyle("API protection mode"), appIdStyle);
    await page.getByRole("tab", { name: "Monitor", exact: true }).click();
    await page.getByText(/Monitor checks regular requests/).waitFor();
    await page.getByRole("tab", { name: "Enforce", exact: true }).click();
    await page.getByText("Enforce blocks requests that fail verification.").waitFor();
    await checkTabs();
    const readSwitch = (el) =>
      el.evaluate((button) => ({
        track: getComputedStyle(button).backgroundColor,
        thumb: getComputedStyle(button.firstElementChild).backgroundColor,
        ring: getComputedStyle(button).getPropertyValue("--tw-ring-color"),
      }));
    const readTheme = async () => [
      await readSwitch(checked),
      await readSwitch(unchecked),
    ];
    const light = await readTheme();
    await page.emulateMedia({ colorScheme: "dark" });
    assert.deepEqual(
      await readTheme(),
      light,
      "Explicit light mode must ignore system dark",
    );
    await page.evaluate(() => (document.documentElement.dataset.mode = "dark"));
    const dark = await readTheme();
    assert.notDeepEqual(
      dark,
      light,
      "Native Kumo dark theme must differ from light",
    );
    await page.emulateMedia({ colorScheme: "light" });
    assert.deepEqual(
      await readTheme(),
      dark,
      "Explicit dark mode must ignore system light",
    );
    await page.evaluate(
      () => (document.documentElement.dataset.mode = "light"),
    );
    assert.deepEqual(await readTheme(), light);
    await page.getByRole("tab", { name: "Settings" }).click();
    const metrics = page.getByRole("switch", {
      name: "Collect verification events",
    });
    await metrics.waitFor();
    const metricsLight = await readSwitch(metrics);
    await page.emulateMedia({ colorScheme: "dark" });
    assert.deepEqual(await readSwitch(metrics), metricsLight);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      `Kumo theme consistency and intrinsic tab layout passed at ${width}px.`,
    );
  }
} finally {
  await browser?.close();
  await server.close();
}
