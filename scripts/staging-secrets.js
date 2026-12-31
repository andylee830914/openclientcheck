import { generateKeyPair, exportJWK } from "jose";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { config: { type: "string" }, widget: { type: "string" } },
});
if (!values.config || !values.widget)
  throw Error(
    "Provide --config and --widget paths; never paste a secret into the command",
  );
const cfgPath = resolve(values.config);
const root = resolve(".openclientcheck-staging");
if (!cfgPath.startsWith(root + "/") || !cfgPath.endsWith("/wrangler.json"))
  throw Error("Use a generated staging configuration only");
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
const origin = cfg.vars?.ISSUER;
if (
  cfg.vars?.STAGING_ONLY !== "true" ||
  !/^openclientcheck-stg-[a-z0-9-]+$/.test(cfg.name) ||
  !new RegExp("^https://" + cfg.name + "\\.[a-z0-9-]+\\.workers\\.dev$").test(
    origin,
  ) ||
  cfg.routes ||
  cfg.route ||
  cfg.workers_dev !== true
)
  throw Error("Unsafe staging configuration");
const input = JSON.parse(readFileSync(resolve(values.widget), "utf8"));
const widget = input.result ?? input.widget ?? input;
if (
  typeof widget.sitekey !== "string" ||
  typeof widget.secret !== "string" ||
  !widget.sitekey ||
  !widget.secret ||
  /^[123]x000000/.test(widget.sitekey) ||
  /^[123]x000000/.test(widget.secret)
)
  throw Error("A real staging widget key pair is required");
const hostname = new URL(origin).hostname;
if (
  !Array.isArray(widget.domains) ||
  widget.domains.length !== 1 ||
  widget.domains[0] !== hostname ||
  (widget.mode && widget.mode !== "managed") ||
  (widget.clearance_level && widget.clearance_level !== "no_clearance")
)
  throw Error("The widget must be scoped exclusively to the staging hostname");
const { privateKey } = await generateKeyPair("ES256", { extractable: true });
const signingKey = JSON.stringify(await exportJWK(privateKey));
const secrets = cfg.d1_databases?.length
  ? {
      SIGNING_KEY: signingKey,
      APP_CREDENTIALS: JSON.stringify({
        "staging-viewer": { siteKey: widget.sitekey, secret: widget.secret },
      }),
    }
  : {
      SIGNING_KEY: signingKey,
      SITE_KEY: widget.sitekey,
      TURNSTILE_SECRET: widget.secret,
    };
writeFileSync(
  dirname(cfgPath) + "/secrets.json",
  JSON.stringify(secrets, null, 2) + "\n",
  { mode: 0o600, flag: "wx" },
);
console.log(
  "Staging secrets prepared. Keep the file private and reuse it for redeployments.",
);
