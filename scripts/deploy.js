import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function deploymentArgs(env, args = []) {
  // Workers Builds provisions runtime bindings through its setup page.
  // Never create, embed, or rotate keys in a build.
  if (env.WORKERS_CI === "1") {
    if (
      args.some(
        (arg) => arg === "--secrets-file" || arg.startsWith("--secrets-file="),
      )
    ) {
      throw Error("Workers Builds must use configured Worker secrets");
    }
    return ["deploy", ...args];
  }
  // Preserve the existing explicit local deployment workflow.
  return ["deploy", "--secrets-file", "secrets.json", ...args];
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  const wrangler = fileURLToPath(
    new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url),
  );
  const child = spawnSync(
    process.execPath,
    [wrangler, ...deploymentArgs(process.env, process.argv.slice(2))],
    {
      stdio: "inherit",
    },
  );
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}
