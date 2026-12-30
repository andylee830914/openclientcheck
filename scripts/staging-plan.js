import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,17}[a-z0-9])?$/;
const subdomainPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const uuidPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const accountPattern = /^[a-f0-9]{32}$/i;
const stageBase = "edgecheck-stg-";

export function stagingPlan({
  accountId,
  subdomain,
  label,
  mode,
  dbId,
  accessIssuer,
  accessAud,
}) {
  if (
    !accountPattern.test(accountId ?? "") ||
    !subdomainPattern.test(subdomain ?? "") ||
    !labelPattern.test(label ?? "") ||
    !["simple", "managed"].includes(mode)
  )
    throw Error(
      "Require a Cloudflare account ID, workers.dev subdomain, unique label and simple/managed mode",
    );
  if (
    (mode === "managed" && !uuidPattern.test(dbId ?? "")) ||
    (mode === "simple" && dbId)
  )
    throw Error(
      "Managed mode requires the ID of a dedicated staging D1 database; simple mode must not bind D1",
    );
  if (accessIssuer || accessAud) {
    if (
      mode !== "managed" ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(
        accessIssuer ?? "",
      ) ||
      !/^[a-f0-9]{64}$/i.test(accessAud ?? "")
    )
      throw Error(
        "Admin config requires managed mode, a real Access issuer and audience",
      );
  }
  const name = stageBase + label + "-" + mode;
  const databaseName = stageBase + label + "-db";
  const origin = "https://" + name + "." + subdomain + ".workers.dev";
  const seed =
    createHash("sha256")
      .update(accountId + ":" + name)
      .digest()
      .readUInt32BE() % 900000000;
  const base = 100000000 + seed;
  const config = {
    name,
    account_id: accountId,
    main: "../../staging/worker.js",
    compatibility_date: "2026-06-01",
    workers_dev: true,
    preview_urls: false,
    assets: {
      directory: "../../staging/dist",
      binding: "ASSETS",
      run_worker_first: true,
    },
    ratelimits: [
      {
        name: "LIMIT",
        namespace_id: String(base),
        simple: { limit: 30, period: 60 },
      },
      {
        name: "LIMIT_LOW",
        namespace_id: String(base + 1),
        simple: { limit: 10, period: 60 },
      },
      {
        name: "LIMIT_HIGH",
        namespace_id: String(base + 2),
        simple: { limit: 60, period: 60 },
      },
      {
        name: "LIMIT_STAGING",
        namespace_id: String(base + 3),
        simple: { limit: 120, period: 60 },
      },
    ],
    observability: { enabled: false },
    vars: {
      STAGING_ONLY: "true",
      ISSUER: origin,
      APP_ID: "staging-viewer",
      ORIGINS: origin,
      TOKEN_TTL_SECONDS: 600,
      EXCHANGE_RPM: 30,
      CHECK_MODE: "enforce",
      AUTO_REFRESH: false,
      METRICS_ENABLED: "false",
    },
    ...(mode === "managed"
      ? {
          d1_databases: [
            {
              binding: "DB",
              database_name: databaseName,
              database_id: dbId,
              migrations_dir: "../../migrations",
            },
          ],
          triggers: { crons: ["*/10 * * * *"] },
        }
      : {}),
  };
  const dir = ".edgecheck-staging/" + label + "-" + mode;
  const seedSql =
    mode === "managed"
      ? "INSERT INTO apps(id,origins,enabled,debug,provider,ttl,refresh,mode,rpm,metric_key) VALUES('staging-viewer','" +
        origin +
        "',1,0,'turnstile',600,0,'enforce',30,lower(hex(randomblob(12)))) ON CONFLICT(id) DO NOTHING;\n"
      : null;
  const adminConfig = accessIssuer
    ? {
        name: stageBase + label + "-admin",
        account_id: accountId,
        main: "../../admin-worker.js",
        compatibility_date: "2026-06-01",
        workers_dev: true,
        preview_urls: false,
        assets: {
          directory: "../../admin/dist",
          binding: "UI",
          run_worker_first: true,
        },
        observability: { enabled: false },
        vars: {
          ACCESS_ISSUER: accessIssuer,
          ACCESS_AUD: accessAud,
          CF_ACCOUNT_ID: accountId,
        },
        d1_databases: config.d1_databases,
      }
    : null;
  return {
    mode,
    name,
    origin,
    databaseName,
    dir,
    config,
    seedSql,
    adminConfig,
  };
}

function run() {
  const { values } = parseArgs({
    options: {
      "account-id": { type: "string" },
      subdomain: { type: "string" },
      label: { type: "string" },
      mode: { type: "string" },
      "db-id": { type: "string" },
      "access-issuer": { type: "string" },
      "access-aud": { type: "string" },
    },
  });
  const plan = stagingPlan({
    accountId: values["account-id"],
    subdomain: values.subdomain,
    label: values.label,
    mode: values.mode,
    dbId: values["db-id"],
    accessIssuer: values["access-issuer"],
    accessAud: values["access-aud"],
  });
  // New installation only: never overwrite an existing plan or secrets.
  mkdirSync(".edgecheck-staging", { recursive: true, mode: 0o700 });
  mkdirSync(plan.dir, { mode: 0o700 });
  writeFileSync(
    plan.dir + "/wrangler.json",
    JSON.stringify(plan.config, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  if (plan.seedSql)
    writeFileSync(plan.dir + "/seed.sql", plan.seedSql, {
      flag: "wx",
      mode: 0o600,
    });
  if (plan.adminConfig)
    writeFileSync(
      plan.dir + "/wrangler.admin.json",
      JSON.stringify(plan.adminConfig, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  const r = plan.dir + "/wrangler.json";
  console.log("Staging-only plan: " + plan.name + "\nOrigin: " + plan.origin);
  console.log(
    "Confirm these resources are new and belong to the selected account before executing:",
  );
  console.log(
    "umask 077; WRANGLER_WRITE_LOGS=false WRANGLER_LOG_SANITIZE=true CLOUDFLARE_ACCOUNT_ID=" +
      plan.config.account_id +
      " npx wrangler turnstile widget create " +
      plan.name +
      " --domain " +
      new URL(plan.origin).hostname +
      " --mode managed --clearance-level no_clearance --region world --json -c " +
      r +
      " > " +
      plan.dir +
      "/widget.json",
  );
  console.log(
    "Redirect widget output to a private file, not the terminal or Git. Use staging:secrets.",
  );
  if (plan.mode === "managed") {
    console.log("npx wrangler d1 migrations apply DB --remote -c " + r);
    console.log(
      "npx wrangler d1 execute DB --remote --file " +
        plan.dir +
        "/seed.sql -c " +
        r,
    );
  }
  console.log("npm run staging:build");
  console.log("npx wrangler deploy --dry-run -c " + r);
  console.log(
    "npx wrangler deploy -c " +
      r +
      " --secrets-file " +
      plan.dir +
      "/secrets.json",
  );
  if (plan.adminConfig) {
    console.log(
      "Verify Access policy at https://" +
        plan.adminConfig.name +
        "." +
        values.subdomain +
        ".workers.dev before deployment.",
    );
    console.log("npm run admin:build");
    console.log("npx wrangler deploy -c " + plan.dir + "/wrangler.admin.json");
  }
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href)
  run();
