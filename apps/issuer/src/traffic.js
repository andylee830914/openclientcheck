import { RATE_PROFILES } from "../../../packages/server/policy.js";

// Names and defaults are stable; deployers can edit simple.limit in Wrangler.
export const DEFAULT_TRAFFIC_PROFILES = Object.freeze({
  low: { label: "Low", ip: 120, app: 300 },
  standard: { label: "Standard", ip: 600, app: 1200 },
  high: { label: "High", ip: 1500, app: 3000 },
  very_high: { label: "Very High", ip: 3000, app: 6000 },
  maximum: { label: "Maximum", ip: 6000, app: 12000 },
});
export const DEFAULT_CEILINGS = Object.freeze({ ip: 6000, issuer: 12000 });
const profileName = (profile, dimension) =>
  "LIMIT_" + profile.toUpperCase() + "_" + dimension.toUpperCase();

export function trafficBindings(base = 1001) {
  const names = [
    ["LIMIT_INGRESS", DEFAULT_CEILINGS.ip],
    ["LIMIT_ISSUER", DEFAULT_CEILINGS.issuer],
    ...RATE_PROFILES.flatMap((p) =>
      ["ip", "app"].map((d) => [
        profileName(p, d),
        DEFAULT_TRAFFIC_PROFILES[p][d],
      ]),
    ),
  ];
  return names.map(([name, limit], i) => ({
    name,
    namespace_id: String(base + i),
    simple: { limit, period: 60 },
  }));
}

export function trafficMetadata(config) {
  const bindings = config.ratelimits ?? [];
  const ids = new Set();
  const quota = (name) => {
    const matches = bindings.filter((b) => b.name === name);
    const b = matches[0];
    if (
      matches.length !== 1 ||
      b.simple?.period !== 60 ||
      !Number.isSafeInteger(b.simple?.limit) ||
      b.simple.limit < 1 ||
      !/^[1-9]\d*$/.test(b.namespace_id) ||
      ids.has(b.namespace_id)
    )
      throw Error("Configure a unique 60-second rate-limit binding: " + name);
    ids.add(b.namespace_id);
    return b.simple.limit;
  };
  const ceilings = {
    ip: quota("LIMIT_INGRESS"),
    issuer: quota("LIMIT_ISSUER"),
  };
  return {
    ceilings,
    profiles: Object.fromEntries(
      RATE_PROFILES.map((p) => [
        p,
        {
          label: DEFAULT_TRAFFIC_PROFILES[p].label,
          ip: quota(profileName(p, "ip")),
          app: quota(profileName(p, "app")),
        },
      ]),
    ),
  };
}

// Native counters are approximate and local to a Cloudflare location.
// Never use a fresh untrusted ID as the installation-wide key.
async function count(env, name, key) {
  if (!env[name]) throw Error("Rate limit unavailable");
  const result = await env[name].limit({ key: env.ISSUER + ":" + key });
  if (typeof result?.success !== "boolean")
    throw Error("Rate limit unavailable");
  return result.success;
}
const ip = (request) =>
  request.headers.get("CF-Connecting-IP")?.slice(0, 64) || "unknown";
export async function admitIngress(env, request) {
  return (
    (await count(env, "LIMIT_INGRESS", ip(request))) &&
    (await count(env, "LIMIT_ISSUER", "all"))
  );
}
export async function admitExchange(env, request) {
  if (!RATE_PROFILES.includes(env.RATE_PROFILE))
    throw Error("Invalid rate profile");
  const key = env.APP_ID;
  return (
    (await count(
      env,
      profileName(env.RATE_PROFILE, "ip"),
      key + ":" + ip(request),
    )) && (await count(env, profileName(env.RATE_PROFILE, "app"), key))
  );
}

export function admissionResponse(
  request,
  status,
  error = status === 429 ? "rate_limit" : "unavailable",
) {
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  const origin = request.headers.get("Origin");
  // Generic public error, not a credential-bearing or app-data response.
  try {
    const url = new URL(origin);
    if (url.origin === origin && ["https:", "http:"].includes(url.protocol)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Expose-Headers"] = "Retry-After";
    }
  } catch {}
  if (status === 429) headers["Retry-After"] = "60";
  return Response.json({ error }, { status, headers });
}
