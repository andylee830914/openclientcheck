import { WorkerEntrypoint } from "cloudflare:workers";
import install, { managedInstallEnv } from "./install-worker.js";
import { command } from "./ring.js";

export default {
  scheduled: install.scheduled,
  async fetch(request, env) {
    try {
      return await install.fetch(request, managedInstallEnv(env));
    } catch {
      return Response.json({ error: "configuration" }, { status: 503 });
    }
  },
};

// A named service binding only. No public HTTP route exposes key operations.
export class KeyAdmin extends WorkerEntrypoint {
  async rotation(op, revision, algorithm) {
    try {
      return await command(
        managedInstallEnv(this.env),
        op,
        revision,
        algorithm,
      );
    } catch {
      return { failed: true };
    }
  }
}
