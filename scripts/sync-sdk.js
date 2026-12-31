import { readFileSync, writeFileSync } from "node:fs";
const source = readFileSync(
  new URL("../packages/web/index.js", import.meta.url),
  "utf8",
);
const target = new URL("../apps/issuer/public/sdk.js", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== source)
    throw Error("Run npm run sdk:sync");
} else writeFileSync(target, source);
