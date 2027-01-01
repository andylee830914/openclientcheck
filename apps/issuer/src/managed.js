import { WorkerEntrypoint } from "cloudflare:workers";
import { command } from "./ring.js";
export { default } from "./worker.js";

// Named RPC entrypoint, never mounted as a public HTTP path.
export class KeyAdmin extends WorkerEntrypoint {
  async rotation(op, revision, algorithm) {
    try {
      return await command(this.env, op, revision, algorithm);
    } catch {
      return { failed: true };
    }
  }
}
