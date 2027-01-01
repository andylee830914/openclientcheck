import {
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import {
  publicKey,
  signingAlgorithm,
  generateSigningKey,
} from "../apps/issuer/src/keys.js";
import { DEFAULT_SIGNING_ALGORITHM } from "../packages/server/algorithms.js";
const file = "secrets.json",
  e = JSON.parse(readFileSync(file)),
  activeKey = JSON.parse(e.SIGNING_KEY);
const [cmd, algorithm] = process.argv.slice(2);
if (
  process.argv.length > 4 ||
  (algorithm && !["stage", "replace"].includes(cmd))
)
  throw Error("An algorithm is only accepted for stage or replace");
if (cmd === "replace") {
  // Only unsupported installations may skip the normal handover. Do not
  // weaken a valid key ring or overwrite an unfinished local rotation.
  let unsupported = false;
  for (const key of [
    activeKey,
    ...(e.EXTRA_PUBLIC_KEY ? [JSON.parse(e.EXTRA_PUBLIC_KEY)] : []),
  ]) {
    try {
      signingAlgorithm(key);
    } catch {
      unsupported = true;
    }
  }
  if (!unsupported) throw Error("Use normal rotation for supported keys");
  if (existsSync(".next-key"))
    throw Error(
      "Securely back up and move .next-key before replacing an unsupported key",
    );
  e.SIGNING_KEY = JSON.stringify(
    await generateSigningKey(algorithm ?? DEFAULT_SIGNING_ALGORITHM),
  );
  e.EXTRA_PUBLIC_KEY = "";
} else {
  const active = await publicKey(activeKey);
  if (cmd === "stage" && !e.EXTRA_PUBLIC_KEY && !e.NEXT_PRIVATE) {
    const next = await generateSigningKey(algorithm ?? active.alg);
    // Keep staged private key offline, outside the Wrangler secrets file.
    writeFileSync(".next-key", JSON.stringify(next), {
      flag: "wx",
      mode: 0o600,
    });
    e.EXTRA_PUBLIC_KEY = JSON.stringify(await publicKey(next));
  } else if (cmd === "activate" && e.EXTRA_PUBLIC_KEY) {
    const next = JSON.parse(readFileSync(".next-key"));
    if ((await publicKey(next)).kid !== JSON.parse(e.EXTRA_PUBLIC_KEY).kid)
      throw Error("Staged key mismatch");
    e.EXTRA_PUBLIC_KEY = JSON.stringify(active);
    e.SIGNING_KEY = JSON.stringify(next);
  } else if (cmd === "retire" && e.EXTRA_PUBLIC_KEY) {
    if (
      (await publicKey(JSON.parse(readFileSync(".next-key")))).kid !==
      active.kid
    )
      throw Error("Activate first");
    e.EXTRA_PUBLIC_KEY = "";
  } else throw Error("Expected stage, activate, retire in order");
}
writeFileSync(".secrets.tmp", JSON.stringify(e, null, 2), {
  mode: 0o600,
  flag: "wx",
});
renameSync(".secrets.tmp", file);
if (cmd === "retire") unlinkSync(".next-key");
console.log(
  "Local files updated. Deploy and verify JWKS before the next step.",
);
