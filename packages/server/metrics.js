import { appCheckHeader } from "./header.js";

// Only static deployment labels. Never pass request-derived values as labels.
const outcomes = new Set([
  "issued",
  "origin",
  "method",
  "invalid_request",
  "rate_limit",
  "size",
  "provider",
  "challenge",
  "hostname",
  "action",
  "configuration",
  "unavailable",
  "verified",
  "invalid",
  "expired",
  "missing",
  "replayed",
]);
export function record(
  env,
  stage,
  result,
  mode = "enforce",
  route = 0,
  site = 0,
) {
  if (env.METRICS_ENABLED !== "true" || !env.METRICS) return;
  if (
    !["issuer", "api"].includes(stage) ||
    !outcomes.has(result) ||
    !["monitor", "enforce"].includes(mode)
  )
    return;
  if (![route, site].every((n) => Number.isInteger(n) && n >= 0 && n <= 99))
    return;
  try {
    env.METRICS.writeDataPoint({
      indexes: [stage],
      blobs: [
        stage,
        result,
        mode,
        "route" + route,
        "site" + site,
        ...(/^[a-f0-9]{24}$/.test(env.METRIC_KEY) ? [env.METRIC_KEY] : []),
      ],
    });
  } catch {
    /* Telemetry must not change the access decision. */
  }
}

export function apiCheck(
  verify,
  env,
  { mode = "enforce", route = 0, origins = [], headerName } = {},
) {
  if (!["enforce", "monitor"].includes(mode)) throw Error("Invalid mode");
  const credentialHeader = appCheckHeader(headerName);
  return async (req) => {
    const token = req.headers.get(credentialHeader);
    const origin = req.headers.get("Origin");
    let result = "missing",
      claims = null,
      site = 0;
    if (token !== null) {
      try {
        const payload = await verify(token);
        const index = origins.indexOf(payload.origin);
        if (
          (origin && origin !== payload.origin) ||
          (origins.length && index < 0)
        )
          result = "origin";
        else {
          result = "verified";
          claims = payload;
          site = index + 1;
        }
      } catch (err) {
        result =
          err.code === "ORIGIN_MISMATCH"
            ? "origin"
            : err.code === "REPLAY"
              ? "replayed"
              : err.code === "ERR_JWT_EXPIRED"
                ? "expired"
                : err.code === "ERR_JWKS_TIMEOUT" ||
                    err.code === "ERR_JOSE_GENERIC" ||
                    (err instanceof TypeError && token)
                  ? "unavailable"
                  : "invalid";
      }
    }
    record(
      env,
      "api",
      result,
      mode,
      route,
      env.METRICS_SITES === "true" ? site : 0,
    );
    return {
      allow: mode === "monitor" || result === "verified",
      result,
      claims,
    };
  };
}

// Optional shared KV preferences. Without KV keep v0.2 behavior.
export async function withSettings(env) {
  if (!env.SETTINGS) return env;
  let v;
  try {
    v = await env.SETTINGS.get("metrics", "json");
  } catch {}
  return {
    ...env,
    METRICS_ENABLED: v?.enabled === true ? "true" : "false",
    METRICS_SITES: v?.sites === true ? "true" : "false",
  };
}
