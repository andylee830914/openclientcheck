import { trafficMetadata } from "../apps/issuer/src/traffic.js";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  configuredOrigin,
  httpsOrigin,
  managedDatabase,
  managedKeyDatabase,
  usesManagedInstaller,
} from "./install-config.js";

const configName = "wrangler.json";
export function initialAppSql(config) {
  const { ISSUER, APP_ID, ORIGINS } = config.vars || {};
  managedDatabase(config);
  if (usesManagedInstaller(config)) managedKeyDatabase(config);
  trafficMetadata(config);
  if (
    !httpsOrigin(ISSUER) ||
    typeof APP_ID !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(APP_ID) ||
    typeof ORIGINS !== "string" ||
    ORIGINS.length > 4096
  ) {
    throw Error(
      "Set a real HTTPS issuer, application ID, and frontend origins in the setup page",
    );
  }
  configuredOrigin(config, ISSUER);
  const origins = [...new Set(ORIGINS.split(",").map((s) => s.trim()))];
  if (!origins.length || origins.length > 99 || !origins.every(httpsOrigin)) {
    throw Error("Enter exact HTTPS origins with no paths or trailing slashes");
  }
  const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
  return (
    "INSERT INTO openclientcheck_installation(id,app_id,origins) " +
    "SELECT 1," +
    quote(APP_ID) +
    "," +
    quote(origins.join(",")) +
    " WHERE NOT EXISTS(SELECT 1 FROM openclientcheck_installation WHERE id=1);"
  );
}

export function deploymentPlan(env, args = [], config) {
  if (env.WORKERS_CI === "1") {
    if (args.some((arg) => arg !== "--dry-run")) {
      throw Error(
        "Workers Builds uses the root managed configuration and configured Worker secrets",
      );
    }
    if (args.includes("--dry-run"))
      return [["deploy", "--dry-run", "-c", configName]];
    // Validate before the first remote write. Use the binding, not the name:
    // the deploy-button service rewrites the D1 binding to the new database.
    const seed = initialAppSql(config);
    return [
      ["d1", "migrations", "apply", "DB", "--remote", "-c", configName],
      ...(usesManagedInstaller(config)
        ? [
            [
              "d1",
              "migrations",
              "apply",
              "KEY_DB",
              "--remote",
              "-c",
              configName,
            ],
          ]
        : []),
      ["d1", "execute", "DB", "--remote", "--command", seed, "-c", configName],
      ["deploy", "-c", configName],
    ];
  }
  const configured = args.some(
    (arg) =>
      arg === "-c" ||
      arg === "--config" ||
      arg.startsWith("-c=") ||
      arg.startsWith("--config="),
  );
  if (!configured)
    throw Error(
      "Use npm run deploy:simple or specify a manual Wrangler configuration with -c",
    );
  return [["deploy", "--secrets-file", "secrets.json", ...args]];
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  const wrangler = fileURLToPath(
    new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url),
  );
  const args = process.argv.slice(2);
  const config =
    process.env.WORKERS_CI === "1" && !args.includes("--dry-run")
      ? JSON.parse(readFileSync(configName, "utf8"))
      : undefined;
  for (const command of deploymentPlan(process.env, args, config)) {
    const child = spawnSync(process.execPath, [wrangler, ...command], {
      stdio: "inherit",
    });
    if (child.error) throw child.error;
    if (child.status !== 0) {
      process.exitCode = child.status ?? 1;
      break;
    }
  }
}
