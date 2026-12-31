import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { resolve, dirname, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { initialAppSql } from "./deploy.js";
import { trafficMetadata } from "../apps/issuer/src/traffic.js";
import {
  configuredOrigin,
  customHostname,
  installationAccount,
  managedDatabase,
  usesManagedInstaller,
  workerName,
} from "./install-config.js";
import { accessValues, discoverAccess } from "./access-discovery.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const wrangler = fileURLToPath(
  new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url),
);
const vite = fileURLToPath(
  new URL("../node_modules/vite/bin/vite.js", import.meta.url),
);
const emptyAccess = {
  ACCESS_ISSUER: "https://REPLACE.cloudflareaccess.com",
  ACCESS_AUD: "REPLACE",
};

export function adminConfigPath(name) {
  if (typeof name !== "string" || !workerName.test(name))
    throw Error("Choose a valid, unused Admin Worker name");
  return "wrangler.admin." + name + ".local.json";
}

export function createAdminConfig(issuerConfig, options = {}) {
  // Validate the same managed configuration the hosted installer accepts.
  // This is a plan only: no SQL writes, secrets or API calls.
  initialAppSql(issuerConfig);
  const settings = (issuerConfig.kv_namespaces || []).filter(
    (b) => b.binding === "SETTINGS",
  );
  if (
    settings.length > 1 ||
    settings.some((b) => !/^[a-f0-9]{32}$/i.test(b.id || ""))
  )
    throw Error("SETTINGS must reference one provisioned KV namespace");
  const keyManagement = usesManagedInstaller(issuerConfig);
  const operators = (options.keyOperators || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (
    operators.some((email) => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) ||
    (!keyManagement && operators.length)
  )
    throw Error(
      "Key operators require a managed signing installer and valid email addresses",
    );
  const issuer = new URL(configuredOrigin(issuerConfig));
  const name = options.name || issuerConfig.name + "-admin";
  if (!workerName.test(name) || name === issuerConfig.name)
    throw Error("Choose a distinct, valid Admin Worker name");
  const account = installationAccount(
    issuerConfig,
    options.accountId,
    options.environmentAccount,
  );
  if (options.domain && options.subdomain)
    throw Error(
      "Choose an Admin custom domain or workers.dev subdomain, not both",
    );
  let hostname, routes;
  if (options.domain) {
    if (!customHostname(options.domain))
      throw Error(
        "Admin custom domain must be a lowercase hostname, without a scheme or path",
      );
    hostname = options.domain;
    routes = [{ pattern: hostname, custom_domain: true }];
  } else {
    const subdomain =
      options.subdomain ||
      (issuer.hostname.endsWith(".workers.dev")
        ? issuer.hostname.split(".")[1]
        : undefined);
    if (!workerName.test(subdomain || ""))
      throw Error(
        "Provide --domain or --subdomain for this custom-domain issuer",
      );
    hostname = name + "." + subdomain + ".workers.dev";
  }
  const origin = "https://" + hostname;
  if (
    origin === issuer.origin ||
    issuerConfig.routes?.some((route) => route?.pattern === hostname) ||
    issuerConfig.vars.ORIGINS.split(",")
      .map((s) => s.trim())
      .includes(origin)
  )
    throw Error(
      "Admin must not use a public issuer or client application hostname",
    );
  return {
    name,
    ...(account ? { account_id: account } : {}),
    main: "apps/admin/worker.js",
    compatibility_date: "2026-06-01",
    workers_dev: !routes,
    preview_urls: false,
    ...(routes ? { routes } : {}),
    assets: {
      directory: "./apps/admin/dist",
      binding: "UI",
      run_worker_first: true,
    },
    observability: { enabled: false },
    vars: {
      ...emptyAccess,
      ADMIN_ORIGIN: origin,
      CF_ACCOUNT_ID: account || "REPLACE",
      TRAFFIC_LIMITS: trafficMetadata(issuerConfig),
      ...(issuerConfig.vars.PLAYGROUND_ENABLED === "false"
        ? { PLAYGROUND_ENABLED: "false" }
        : {}),
      ...(keyManagement
        ? { KEY_OPERATORS: [...new Set(operators)].join(",") }
        : {}),
    },
    ...(keyManagement
      ? {
          services: [
            {
              binding: "KEY_ADMIN",
              service: issuerConfig.name,
              entrypoint: "KeyAdmin",
            },
          ],
        }
      : {}),
    ...(settings.length
      ? { kv_namespaces: [{ binding: "SETTINGS", id: settings[0].id }] }
      : {}),
    d1_databases: [
      {
        ...managedDatabase(issuerConfig),
        migrations_dir: "deploy/migrations/registry",
      },
    ],
  };
}

// Existing generated configurations are never silently reset to placeholders.
export function reuseAdminConfig(proposed, existing) {
  if (!existing) return proposed;
  const original = structuredClone(existing);
  const { ACCESS_ISSUER, ACCESS_AUD } = original.vars || {};
  if (!isDeepStrictEqual({ ACCESS_ISSUER, ACCESS_AUD }, emptyAccess))
    accessValues(ACCESS_ISSUER, ACCESS_AUD);
  // Only profile metadata may follow a retuned issuer. Access and DB stay pinned.
  original.vars = {
    ...original.vars,
    ...emptyAccess,
    TRAFFIC_LIMITS: proposed.vars.TRAFFIC_LIMITS,
  };
  if (!isDeepStrictEqual(original, proposed))
    throw Error(
      "Existing Admin config differs from this plan; review it or choose a new Admin Worker name",
    );
  return {
    ...existing,
    vars: { ...existing.vars, TRAFFIC_LIMITS: proposed.vars.TRAFFIC_LIMITS },
  };
}

export function configureAccess(config, values, replace = false) {
  const validated = accessValues(values.ACCESS_ISSUER, values.ACCESS_AUD);
  const existing = {
    ACCESS_ISSUER: config.vars?.ACCESS_ISSUER,
    ACCESS_AUD: config.vars?.ACCESS_AUD,
  };
  if (!isDeepStrictEqual(existing, emptyAccess)) {
    accessValues(existing.ACCESS_ISSUER, existing.ACCESS_AUD);
    if (!replace && !isDeepStrictEqual(existing, validated))
      throw Error(
        "Access application changed. Review the new policy and use --replace to intentionally rebind.",
      );
  }
  return { ...config, vars: { ...config.vars, ...validated } };
}

function assertAdminConfig(path, config) {
  if (
    dirname(resolve(path)) !== resolve(root) ||
    basename(path) !== adminConfigPath(config.name) ||
    config.main !== "apps/admin/worker.js" ||
    config.preview_urls !== false ||
    config.assets?.directory !== "./apps/admin/dist" ||
    config.assets?.binding !== "UI" ||
    config.assets?.run_worker_first !== true ||
    config.d1_databases?.length !== 1 ||
    typeof config.vars?.ADMIN_ORIGIN !== "string"
  )
    throw Error("Use a generated Admin configuration in the repository root");
  managedDatabase(config);
  configuredOrigin(config, config.vars?.ADMIN_ORIGIN);
}

export function assertInstallationMarker(result, appId) {
  const rows =
    Array.isArray(result) && result.length === 1 && result[0]?.success === true
      ? result[0].results
      : undefined;
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.app_id !== appId)
    throw Error(
      "The selected D1 database does not contain the issuer's initialized OpenClientCheck registry",
    );
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function writeNew(path, config) {
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
function replaceJson(path, config) {
  const temp = path + ".tmp-" + randomUUID();
  try {
    writeNew(temp, config);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
function accountEnv(config) {
  const account = installationAccount(
    config,
    undefined,
    process.env.CLOUDFLARE_ACCOUNT_ID,
  );
  return {
    ...process.env,
    ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}),
  };
}
function command(file, args, { capture = false, env = process.env } = {}) {
  const child = spawnSync(process.execPath, [file, ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (child.error || child.status !== 0) {
    if (capture)
      throw Error(
        "Wrangler could not verify the initialized D1 registry; check login, account and D1 read permission",
      );
    throw Error(
      "Admin build or deployment failed. Review Wrangler output and retry with the saved configuration.",
    );
  }
  return child.stdout;
}
function deployAdmin(path, config, dryRun = false) {
  assertAdminConfig(path, config);
  const env = accountEnv(config);
  command(vite, ["build", "apps/admin"], { env });
  command(wrangler, ["deploy", "-c", path, ...(dryRun ? ["--dry-run"] : [])], {
    env,
  });
}

const setupOptions = {
  "issuer-config": { type: "string", default: "wrangler.json" },
  name: { type: "string" },
  domain: { type: "string" },
  subdomain: { type: "string" },
  "account-id": { type: "string" },
  "key-operators": { type: "string" },
  apply: { type: "boolean" },
  "dry-run": { type: "boolean" },
};
const accessOptions = {
  config: { type: "string" },
  "access-issuer": { type: "string" },
  "access-aud": { type: "string" },
  replace: { type: "boolean" },
  apply: { type: "boolean" },
  "dry-run": { type: "boolean" },
};
export async function runAdmin(mode, args) {
  const options = parseArgs({
    args,
    options: mode === "setup" ? setupOptions : accessOptions,
    strict: true,
  }).values;
  if (options.apply && options["dry-run"])
    throw Error("Use either --apply or --dry-run");
  if (options.apply && process.env.WORKERS_CI === "1")
    throw Error(
      "Apply the Admin setup from an authenticated local CLI, not the public issuer build",
    );
  if (mode === "setup") {
    const issuerPath = resolve(root, options["issuer-config"]);
    const issuer = readJson(issuerPath);
    const plan = createAdminConfig(issuer, {
      name: options.name,
      domain: options.domain,
      subdomain: options.subdomain,
      accountId: options["account-id"],
      keyOperators: options["key-operators"],
      environmentAccount: process.env.CLOUDFLARE_ACCOUNT_ID,
    });
    const file = adminConfigPath(plan.name);
    const path = resolve(root, file);
    const existing = existsSync(path) ? readJson(path) : undefined;
    const config = reuseAdminConfig(plan, existing);
    console.log(
      "Admin Worker: " +
        plan.name +
        "\nAdmin origin: " +
        plan.vars.ADMIN_ORIGIN +
        "\nShared registry: " +
        plan.d1_databases[0].database_name +
        " (" +
        plan.d1_databases[0].database_id +
        ")" +
        "\nLocal config: " +
        file +
        "\nTraffic profile limits: " +
        JSON.stringify(config.vars.TRAFFIC_LIMITS) +
        (config.services
          ? "\nKey operators: " +
            (config.vars.KEY_OPERATORS || "(none; rotation disabled)")
          : ""),
    );
    if (!existing) {
      writeNew(path, config);
      if (options.apply)
        throw Error(
          "Review the new local plan and repeat --apply; no Cloudflare resources changed",
        );
    }
    if (options.apply) {
      // A read-only check before publishing prevents attaching to a DB that
      // was never initialized by the managed issuer. Admin runs no migrations.
      const output = command(
        wrangler,
        [
          "d1",
          "execute",
          "DB",
          "--remote",
          "-c",
          issuerPath,
          "--command",
          "SELECT app_id FROM openclientcheck_installation WHERE id=1",
          "--json",
        ],
        {
          capture: true,
          env: accountEnv(config),
        },
      );
      let marker;
      try {
        marker = JSON.parse(output);
      } catch {
        throw Error("Could not read the issuer D1 verification result");
      }
      assertInstallationMarker(marker, issuer.vars.APP_ID);
      if (existing && !isDeepStrictEqual(config, existing))
        replaceJson(path, config);
      deployAdmin(path, config);
      console.log(
        "Enable Cloudflare Access for this Admin Worker, scope All traffic, and allow only trusted administrators.",
      );
      console.log(
        "Then run: npm run admin:access -- --config " + file + " --apply",
      );
    } else if (options["dry-run"]) deployAdmin(path, config, true);
    else
      console.log(
        "No Cloudflare resources changed. Review the distinct, unused Worker name, then repeat with --apply.",
      );
    return;
  }
  if (mode !== "access" || !options.config)
    throw Error("Provide --config with the generated Admin configuration");
  const path = resolve(root, options.config);
  const config = readJson(path);
  assertAdminConfig(path, config);
  const hasManual = Boolean(options["access-issuer"] || options["access-aud"]);
  if (hasManual && !(options["access-issuer"] && options["access-aud"]))
    throw Error(
      "Provide both --access-issuer and --access-aud, or neither for discovery",
    );
  const access = hasManual
    ? accessValues(options["access-issuer"], options["access-aud"])
    : await discoverAccess(config.vars.ADMIN_ORIGIN);
  const updated = configureAccess(config, access, options.replace);
  console.log(
    "Validated Access verifier settings for " + config.vars.ADMIN_ORIGIN + ".",
  );
  if (options.apply) {
    replaceJson(path, updated);
    deployAdmin(path, updated);
    console.log(
      "Admin deployment complete. Test anonymous denial and sign in with your allowed account.",
    );
  } else if (options["dry-run"]) {
    // Dry runs must not replace even a local saved Access configuration.
    const temp = resolve(
      root,
      adminConfigPath(config.name) + "." + randomUUID() + ".dry-run.json",
    );
    try {
      writeNew(temp, updated);
      // Validate the original name/path separately, then use a disposable
      // file solely for Wrangler dry-run (assets and imports stay root-relative).
      command(vite, ["build", "apps/admin"], { env: accountEnv(updated) });
      command(wrangler, ["deploy", "--dry-run", "-c", temp], {
        env: accountEnv(updated),
      });
    } finally {
      rmSync(temp, { force: true });
    }
  } else
    console.log(
      "No configuration changed; repeat with --apply to save and deploy.",
    );
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  try {
    await runAdmin(process.argv[2], process.argv.slice(3));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
