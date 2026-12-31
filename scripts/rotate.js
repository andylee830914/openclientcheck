import { generateKeyPair, exportJWK } from "jose";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { publicKey } from "../apps/issuer/src/keys.js";
const file = "secrets.json",
  e = JSON.parse(readFileSync(file)),
  active = await publicKey(JSON.parse(e.SIGNING_KEY));
const cmd = process.argv[2];
if (cmd === "stage" && !e.EXTRA_PUBLIC_KEY && !e.NEXT_PRIVATE) {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  const next = await exportJWK(privateKey);
  // Keep staged private key offline, outside the Wrangler secrets file.
  writeFileSync(".next-key", JSON.stringify(next), { flag: "wx", mode: 0o600 });
  e.EXTRA_PUBLIC_KEY = JSON.stringify(await publicKey(next));
} else if (cmd === "activate" && e.EXTRA_PUBLIC_KEY) {
  const next = JSON.parse(readFileSync(".next-key"));
  if ((await publicKey(next)).kid !== JSON.parse(e.EXTRA_PUBLIC_KEY).kid)
    throw Error("Staged key mismatch");
  e.EXTRA_PUBLIC_KEY = JSON.stringify(active);
  e.SIGNING_KEY = JSON.stringify(next);
} else if (cmd === "retire" && e.EXTRA_PUBLIC_KEY) {
  if (
    (await publicKey(JSON.parse(readFileSync(".next-key")))).kid !== active.kid
  )
    throw Error("Activate first");
  e.EXTRA_PUBLIC_KEY = "";
} else throw Error("Expected stage, activate, retire in order");
writeFileSync(".secrets.tmp", JSON.stringify(e, null, 2), {
  mode: 0o600,
  flag: "wx",
});
renameSync(".secrets.tmp", file);
if (cmd === "retire") {
  const { unlinkSync } = await import("node:fs");
  unlinkSync(".next-key");
}
console.log(
  "Local files updated. Deploy and verify JWKS before the next step.",
);
