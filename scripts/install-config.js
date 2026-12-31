// Shared validation for the managed installer and its independent admin.
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const workerName = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const accountIdPattern = /^[a-f0-9]{32}$/i;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function httpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.origin === value &&
      url.hostname !== "replace.example"
    );
  } catch {
    return false;
  }
}

export function customHostname(value) {
  return (
    typeof value === "string" &&
    value.length <= 253 &&
    value.includes(".") &&
    value !== "workers.dev" &&
    value !== "cloudflareaccess.com" &&
    !value.endsWith(".workers.dev") &&
    !value.endsWith(".cloudflareaccess.com") &&
    value.split(".").every((label) => dnsLabel.test(label)) &&
    /[a-z]/.test(value.split(".").at(-1)) &&
    value !== "replace.example"
  );
}

export function managedDatabase(config) {
  const bindings =
    config.d1_databases?.filter((binding) => binding.binding === "DB") || [];
  const db = bindings[0];
  if (
    bindings.length !== 1 ||
    !uuid.test(db?.database_id || "") ||
    db.database_id === "00000000-0000-0000-0000-000000000000" ||
    typeof db.database_name !== "string" ||
    !db.database_name.trim()
  ) {
    throw Error(
      "Cloudflare must provision a dedicated D1 database before deploying",
    );
  }
  return {
    binding: "DB",
    database_name: db.database_name,
    database_id: db.database_id,
  };
}

export function usesManagedInstaller(config) {
  return config.main === "apps/issuer/src/install-managed.js";
}

export function managedKeyDatabase(config) {
  const app = managedDatabase(config);
  const bindings =
    config.d1_databases?.filter((binding) => binding.binding === "KEY_DB") ||
    [];
  const db = bindings[0];
  if (
    bindings.length !== 1 ||
    !uuid.test(db?.database_id || "") ||
    db.database_id === "00000000-0000-0000-0000-000000000000" ||
    db.database_id.toLowerCase() === app.database_id.toLowerCase() ||
    typeof db.database_name !== "string" ||
    !db.database_name.trim() ||
    db.database_name === app.database_name ||
    db.migrations_dir !== "deploy/migrations/keys"
  ) {
    throw Error(
      "Cloudflare must provision a separate dedicated key D1 database before deploying",
    );
  }
  return db;
}

// Do not accept an arbitrary JWT issuer: bind it to an actual configured
// Worker hostname. Custom domains must be explicitly declared, not inferred.
export function configuredOrigin(config, value = config.vars?.ISSUER) {
  if (!workerName.test(config.name || "") || !httpsOrigin(value))
    throw Error("Set a valid Worker name and exact HTTPS issuer origin");
  const url = new URL(value);
  if (url.port) throw Error("Use HTTPS without a custom port");
  if (url.hostname.endsWith(".workers.dev")) {
    const labels = url.hostname.split(".");
    if (
      labels.length !== 4 ||
      labels[0] !== config.name ||
      !dnsLabel.test(labels[1]) ||
      config.workers_dev === false
    )
      throw Error("Issuer must match the new Worker's workers.dev hostname");
  } else if (
    !customHostname(url.hostname) ||
    !config.routes?.some(
      (route) =>
        route?.custom_domain === true && route.pattern === url.hostname,
    )
  ) {
    throw Error(
      "Custom issuer requires the exact hostname as a custom_domain route in Wrangler configuration",
    );
  }
  return url.origin;
}

export function installationAccount(config, requested, environmentAccount) {
  const choices = [config.account_id, requested, environmentAccount].filter(
    Boolean,
  );
  if (
    choices.some((id) => !accountIdPattern.test(id)) ||
    new Set(choices.map((id) => id.toLowerCase())).size > 1
  )
    throw Error(
      "Cloudflare account IDs are invalid or disagree with the issuer configuration",
    );
  return choices[0]?.toLowerCase();
}
