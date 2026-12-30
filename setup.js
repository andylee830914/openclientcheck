import { generateKeyPair, exportJWK } from "jose";
import { writeFileSync } from "node:fs";
const { privateKey } = await generateKeyPair("ES256", { extractable: true });
const local = process.argv[2] !== "production";
const file = local ? ".dev.vars" : "secrets.json";
const values = {
  SIGNING_KEY: JSON.stringify(await exportJWK(privateKey)),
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
