import { generateSigningKey } from "../apps/issuer/src/keys.js";
import { existsSync, writeFileSync } from "node:fs";
const local = process.argv[2] !== "production";
if (local && existsSync(".dev.vars") && !existsSync("deploy/.dev.vars"))
  throw Error("Move your existing .dev.vars to deploy/.dev.vars before setup.");
const privateKey = await generateSigningKey(process.env.SIGNING_ALGORITHM);
const file = local ? "deploy/.dev.vars" : "secrets.json";
const values = {
  SIGNING_KEY: JSON.stringify(privateKey),
  TURNSTILE_SECRET: local ? "1x0000000000000000000000000000000AA" : "REPLACE",
  SITE_KEY: local ? "1x00000000000000000000AA" : "REPLACE",
  ISSUER: local ? "http://localhost:8787" : "https://REPLACE",
  APP_ID: "demo-web",
  ORIGINS: local ? "http://localhost:8787" : "https://REPLACE",
};
writeFileSync(
  file,
  local
    ? Object.entries(values)
        .map(([k, v]) => k + "='" + v + "'")
        .join("\n")
    : JSON.stringify(values, null, 2),
  { mode: 0o600, flag: "wx" },
);
console.log("Created " + file + " — keep private.");
