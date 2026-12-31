import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  createAdminConfig,
  adminConfigPath,
  reuseAdminConfig,
  configureAccess,
  assertInstallationMarker,
} from "../scripts/admin-install.js";
import { accessValues, discoverAccess } from "../scripts/access-discovery.js";
import { initialAppSql, deploymentPlan } from "../scripts/deploy.js";
import { handle } from "../apps/admin/worker.js";

const template = JSON.parse(
  readFileSync(new URL("../wrangler.json", import.meta.url), "utf8"),
);
const dbId = "12345678-1234-1234-1234-123456789abc";
const accountId = "a".repeat(32);
const aud = "b".repeat(64);
const team = "https://example-team.cloudflareaccess.com";
function provisioned(name = "openclientcheck-test") {
  const config = structuredClone(template);
  config.name = name;
  config.account_id = accountId;
  config.vars = {
    ISSUER: "https://" + name + ".account.workers.dev",
    APP_ID: "viewer",
    ORIGINS: "https://viewer.example.com",
  };
  config.d1_databases[0].database_id = dbId;
  config.d1_databases[0].database_name = "selected-db";
  config.d1_databases[1].database_id = "12345678-1234-1234-1234-123456789abd";
  return config;
}
test("default Admin has a distinct workers.dev hostname and exactly the installed D1 binding", () => {
  const issuer = provisioned();
  issuer.vars.SIGNING_KEY = "not-for-admin";
  issuer.vars.TURNSTILE_SECRET = "not-for-admin";
  const config = createAdminConfig(issuer, {
    keyOperators: "Ops@example.com,ops@example.com",
  });
  assert.equal(config.name, "openclientcheck-test-admin");
  assert.equal(
    config.vars.ADMIN_ORIGIN,
    "https://openclientcheck-test-admin.account.workers.dev",
  );
  assert.equal(config.account_id, accountId);
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.assets.run_worker_first, true);
  assert.deepEqual(config.d1_databases, [
    {
      binding: "DB",
      database_name: "selected-db",
      database_id: dbId,
      migrations_dir: "deploy/migrations/registry",
    },
  ]);
  assert.ok(!JSON.stringify(config).includes("not-for-admin"));
  assert.deepEqual(config.services, [
    { binding: "KEY_ADMIN", service: issuer.name, entrypoint: "KeyAdmin" },
  ]);
  assert.equal(config.vars.KEY_OPERATORS, "ops@example.com");
  assert.throws(() => createAdminConfig(issuer, { keyOperators: "invalid" }));
  assert.ok(!config.d1_databases.some((b) => b.binding === "KEY_DB"));
  const legacy = structuredClone(issuer);
  legacy.main = "apps/issuer/src/install-worker.js";
  legacy.d1_databases.pop();
  assert.equal(createAdminConfig(legacy).services, undefined);
  assert.equal(config.analytics_engine_datasets, undefined);
  assert.equal(config.vars.ACCESS_AUD, "REPLACE");
  assert.equal(
    adminConfigPath(config.name),
    "wrangler.admin.openclientcheck-test-admin.local.json",
  );
});
test("custom issuer requires a matching explicit custom-domain route, and admin is independently pinned", () => {
  const issuer = provisioned();
  issuer.vars.ISSUER = "https://check.example.com";
  assert.throws(() => initialAppSql(issuer), /custom_domain/);
  issuer.routes = [{ pattern: "check.example.com", custom_domain: true }];
  issuer.workers_dev = false;
  assert.ok(initialAppSql(issuer).includes("openclientcheck_installation"));
  assert.equal(deploymentPlan({ WORKERS_CI: "1" }, [], issuer).length, 4);
  assert.throws(() => createAdminConfig(issuer), /--domain or --subdomain/);
  const admin = createAdminConfig(issuer, {
    domain: "check-admin.example.com",
  });
  assert.equal(admin.workers_dev, false);
  assert.deepEqual(admin.routes, [
    { pattern: "check-admin.example.com", custom_domain: true },
  ]);
  assert.equal(admin.vars.ADMIN_ORIGIN, "https://check-admin.example.com");
  assert.throws(
    () => createAdminConfig(issuer, { domain: "check.example.com" }),
    /public issuer/,
  );
  assert.throws(
    () => createAdminConfig(issuer, { domain: "viewer.example.com" }),
    /client application/,
  );
  assert.throws(
    () => createAdminConfig(issuer, { domain: "other.account.workers.dev" }),
    /custom domain/,
  );
  assert.throws(
    () =>
      createAdminConfig(issuer, {
        name: issuer.name,
        domain: "admin.example.com",
      }),
    /distinct/,
  );
});
test("unprovisioned, mismatched accounts and invalid names never produce an Admin plan", () => {
  assert.throws(() => createAdminConfig(template), /provision/);
  assert.throws(
    () => createAdminConfig(provisioned(), { accountId: "b".repeat(32) }),
    /disagree/,
  );
  assert.throws(
    () =>
      createAdminConfig(provisioned(), { environmentAccount: "b".repeat(32) }),
    /disagree/,
  );
  assert.throws(
    () => createAdminConfig(provisioned(), { name: "bad/name" }),
    /valid/,
  );
  assert.throws(
    () =>
      createAdminConfig(provisioned(), { domain: "https://admin.example.com" }),
    /hostname/,
  );
  assert.throws(
    () =>
      createAdminConfig(provisioned(), {
        domain: "test.example.com",
        subdomain: "account",
      }),
    /not both/,
  );
});
test("Admin setup preserves existing verified Access and refuses to overwrite a different DB or configuration", () => {
  const planned = createAdminConfig(provisioned());
  const configured = configureAccess(planned, accessValues(team, aud));
  assert.deepEqual(reuseAdminConfig(planned, configured), configured);
  assert.throws(
    () =>
      reuseAdminConfig(planned, {
        ...configured,
        d1_databases: [
          { ...configured.d1_databases[0], database_id: "different" },
        ],
      }),
    /differs/,
  );
  assert.throws(
    () => configureAccess(configured, accessValues(team, "c".repeat(64))),
    /--replace/,
  );
  const changed = configureAccess(
    configured,
    accessValues(team, "c".repeat(64)),
    true,
  );
  assert.equal(changed.vars.ACCESS_AUD, "c".repeat(64));
  assert.equal(configured.vars.ACCESS_AUD, aud);
  assert.throws(() => accessValues("https://evil.example", aud));
  assert.throws(() => accessValues(team, "not-an-aud"));
});
test("only the initialized registry's matching installation marker passes the read-only check", () => {
  assert.doesNotThrow(() =>
    assertInstallationMarker(
      [{ success: true, results: [{ app_id: "viewer" }] }],
      "viewer",
    ),
  );
  for (const result of [
    [],
    [{ success: false, results: [{ app_id: "viewer" }] }],
    [{ success: true, results: [] }],
    [{ success: true, results: [{ app_id: "other" }] }],
  ])
    assert.throws(
      () => assertInstallationMarker(result, "viewer"),
      /initialized/,
    );
});
test("generated config fails closed before Access, rejects other hosts and never serves assets", async () => {
  const config = createAdminConfig(provisioned());
  const e = {
    ...config.vars,
    UI: {
      fetch: () => {
        throw Error("must not serve");
      },
    },
  };
  assert.equal((await handle(new Request(e.ADMIN_ORIGIN), e)).status, 403);
  const response = await handle(
    new Request("https://other.example"),
    e,
    async () => ({ email: "allowed@example.com" }),
  );
  assert.equal(response.status, 403);
});
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const kid = "test-key";
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid,
  alg: "RS256",
  use: "sig",
};
const origin = "https://openclientcheck-admin.example.com";
const now = () => 1700000000000;
const claims = {
  auth_domain: "example-team.cloudflareaccess.com",
  type: "match",
  hostname: "openclientcheck-admin.example.com",
  aud,
  iat: now() / 1000,
};
function metadata(patch = {}, protectedHeader = {}, key = privateKey) {
  const a = Buffer.from(
    JSON.stringify({ alg: "RS256", kid, ...protectedHeader }),
  ).toString("base64url");
  const b = Buffer.from(JSON.stringify({ ...claims, ...patch })).toString(
    "base64url",
  );
  return (
    a +
    "." +
    b +
    "." +
    sign("RSA-SHA256", Buffer.from(a + "." + b), key).toString("base64url")
  );
}
function fixture(token, keys = [jwk]) {
  const calls = [];
  return {
    calls,
    fetcher: async (url, opts) => {
      calls.push({ url, opts });
      if (url === origin + "/")
        return new Response(null, {
          status: 302,
          headers: {
            ...(token ? { "cf-access-metadata": token } : {}),
            location: "https://login.example/",
          },
        });
      assert.equal(url, team + "/cdn-cgi/access/certs");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.credentials, "omit");
      return Response.json({ keys });
    },
  };
}
test("signed Access discovery authenticates the real matching hostname without Access API credentials", async () => {
  const f = fixture(metadata());
  assert.deepEqual(
    await discoverAccess(origin, { ...f, now }),
    accessValues(team, aud),
  );
  assert.equal(f.calls.length, 2);
  const head = f.calls[0].opts;
  assert.equal(head.method, "HEAD");
  assert.equal(head.redirect, "manual");
  assert.equal(head.credentials, "omit");
  assert.deepEqual(head.headers, { "cf-access-metadata-request": "true" });
});
test("missing protection, forged metadata, invalid claims and untrusted domains fail closed", async () => {
  const f = fixture(null);
  await assert.rejects(discoverAccess(origin, { ...f, now }), /enable Access/);
  assert.equal(f.calls.length, 1);
  const wrongDomain = fixture(metadata({ auth_domain: "attacker.example" }));
  await assert.rejects(
    discoverAccess(origin, { ...wrongDomain, now }),
    /verified/,
  );
  assert.equal(wrongDomain.calls.length, 1);
  const wrongKey = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  }).privateKey;
  for (const value of [
    metadata({ hostname: "different.example.com" }),
    metadata({ type: "other" }),
    metadata({ aud: "invalid" }),
    metadata({ iat: now() / 1000 - 86401 }),
    metadata({ iat: now() / 1000 + 301 }),
    metadata({ exp: now() / 1000 - 1 }),
    metadata({}, { alg: "none" }),
    metadata({}, {}, wrongKey),
    metadata() + "extra",
  ]) {
    const f = fixture(value);
    await assert.rejects(discoverAccess(origin, { ...f, now }), /verified/);
  }
  await assert.rejects(
    discoverAccess(origin, { ...fixture(metadata(), []), now }),
    /verified/,
  );
});
test("admin:setup entrypoint writes only the named local config when not applied", () => {
  const root = resolve(import.meta.dirname, "..");
  const name = "openclientcheck-test-" + process.pid;
  const issuer = provisioned(name);
  const input = resolve(root, "wrangler.admin." + name + ".local.json.input");
  const output = resolve(root, adminConfigPath(name + "-admin"));
  try {
    writeFileSync(input, JSON.stringify(issuer), { flag: "wx", mode: 0o600 });
    const child = spawnSync(
      process.execPath,
      ["scripts/admin-install.js", "setup", "--issuer-config", input],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId },
      },
    );
    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /No Cloudflare resources changed/);
    assert.deepEqual(
      JSON.parse(readFileSync(output, "utf8")),
      createAdminConfig(issuer),
    );
  } finally {
    rmSync(input, { force: true });
    rmSync(output, { force: true });
  }
});

test("an initial --apply creates only a reviewable plan and stops before remote operations", () => {
  const root = resolve(import.meta.dirname, "..");
  const name = "openclientcheck-review-" + process.pid;
  const issuer = provisioned(name);
  const input = resolve(root, "wrangler.admin." + name + ".local.json.input");
  const output = resolve(root, adminConfigPath(name + "-admin"));
  try {
    writeFileSync(input, JSON.stringify(issuer), { flag: "wx", mode: 0o600 });
    const child = spawnSync(
      process.execPath,
      [
        "scripts/admin-install.js",
        "setup",
        "--issuer-config",
        input,
        "--apply",
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          WORKERS_CI: "0",
          CLOUDFLARE_ACCOUNT_ID: accountId,
        },
      },
    );
    assert.notEqual(child.status, 0);
    assert.match(child.stderr, /Review the new local plan/);
    assert.deepEqual(
      JSON.parse(readFileSync(output, "utf8")),
      createAdminConfig(issuer),
    );
  } finally {
    rmSync(input, { force: true });
    rmSync(output, { force: true });
  }
});
