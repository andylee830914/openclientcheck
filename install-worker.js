import worker from "./worker.js";

const apiPaths = new Set([
  "/exchange",
  "/config",
  "/protected",
  "/.well-known/jwks.json",
]);

function scopedLimiter(binding, issuer) {
  if (!binding) return undefined;
  // Distinct installations in one Cloudflare account may use the same
  // template namespace IDs. Partition counters by the configured issuer.
  return {
    limit: ({ key }) => binding.limit({ key: issuer + ":" + key }),
  };
}

export default {
  scheduled: worker.scheduled,
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      !env.DB ||
      !env.ISSUER ||
      url.origin !== env.ISSUER ||
      url.protocol !== "https:"
    ) {
      return Response.json({ error: "configuration" }, { status: 503 });
    }
    // Apply a coarse admission limit before any catalog or signing-key work.
    // The existing per-app exchange limiter remains independent.
    if (apiPaths.has(url.pathname)) {
      try {
        if (!env.LIMIT_INGRESS) throw Error("Missing admission limit");
        const result = await scopedLimiter(env.LIMIT_INGRESS, env.ISSUER).limit(
          {
            key: request.headers.get("CF-Connecting-IP") || "unknown",
          },
        );
        if (!result || typeof result.success !== "boolean")
          throw Error("Invalid admission result");
        if (!result.success)
          return Response.json({ error: "rate_limit" }, { status: 429 });
      } catch {
        return Response.json({ error: "unavailable" }, { status: 503 });
      }
    }
    // The initial single widget uses the setup-page fields. An explicit
    // multi-app map is authoritative, including for the original app.
    const credentials =
      env.APP_CREDENTIALS === undefined && env.APP_ID
        ? JSON.stringify({
            [env.APP_ID]: {
              siteKey: env.SITE_KEY,
              secret: env.TURNSTILE_SECRET,
            },
          })
        : env.APP_CREDENTIALS;
    return worker.fetch(request, {
      ...env,
      APP_CREDENTIALS: credentials,
      LIMIT: scopedLimiter(env.LIMIT, env.ISSUER),
      LIMIT_LOW: scopedLimiter(env.LIMIT_LOW, env.ISSUER),
      LIMIT_HIGH: scopedLimiter(env.LIMIT_HIGH, env.ISSUER),
    });
  },
};
