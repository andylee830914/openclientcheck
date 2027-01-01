import { SIGNING_ALGORITHMS } from "../../packages/server/algorithms.js";
import { manage } from "../issuer/src/registry.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
let jwks, previous;
export async function authenticate(req, e, keys) {
  const issuer = e.ACCESS_ISSUER;
  if (
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
    !e.ACCESS_AUD ||
    e.ACCESS_AUD === "REPLACE"
  )
    throw Error();
  if (previous !== issuer) {
    jwks = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
    previous = issuer;
  }
  const { payload } = await jwtVerify(
    req.headers.get("Cf-Access-Jwt-Assertion"),
    keys || jwks,
    {
      issuer,
      audience: e.ACCESS_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub", "email"],
    },
  );
  return payload;
}
export async function handle(req, e, auth = authenticate) {
  const reply = (obj, status = 200) =>
    Response.json(obj, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  const url = new URL(req.url);
  if (e.ADMIN_ORIGIN && url.origin !== e.ADMIN_ORIGIN)
    return reply({ error: "access" }, 403);
  let identity;
  try {
    identity = await auth(req, e);
  } catch {
    return reply({ error: "access" }, 403);
  }
  try {
    if (url.pathname === "/api/keys") {
      if (!e.KEY_ADMIN) return reply({ available: false });
      if (
        !identity?.email ||
        !(e.KEY_OPERATORS || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .includes(identity.email.toLowerCase())
      )
        return reply({ denied: true }, 403);
      let op = "status",
        revision = 0,
        algorithm;
      if (req.method !== "GET") {
        if (
          req.method !== "PUT" ||
          req.headers.get("Origin") !== url.origin ||
          req.headers.get("Content-Type") !== "application/json"
        )
          return reply({}, 403);
        const v = await req.json().catch(() => null);
        if (
          !["initialize", "stage", "activate", "retire", "replace"].includes(
            v?.op,
          ) ||
          !Number.isSafeInteger(v?.revision) ||
          (v.algorithm !== undefined &&
            (!["stage", "replace"].includes(v.op) ||
              !SIGNING_ALGORITHMS.includes(v.algorithm)))
        )
          return reply({}, 400);
        op = v.op;
        revision = v.revision;
        algorithm = v.algorithm;
      }
      const result = await e.KEY_ADMIN.rotation(op, revision, algorithm);
      if (result.failed) return reply({}, 503);
      if (result.conflict) return reply({}, 409);
      return reply(result);
    }
    if (url.pathname === "/api/apps") return await manage(req, e, reply);
    if (url.pathname === "/api/settings") {
      if (!e.SETTINGS) return reply({ editable: false });
      if (req.method === "PUT") {
        if (
          req.headers.get("Origin") !== url.origin ||
          req.headers.get("Content-Type") !== "application/json"
        )
          return reply({}, 403);
        const { enabled, sites, playground } = await req.json();
        if (
          typeof enabled !== "boolean" ||
          typeof sites !== "boolean" ||
          (playground !== undefined && typeof playground !== "boolean") ||
          (!enabled && sites)
        )
          return reply({}, 400);
        const previous =
          playground === undefined
            ? await e.SETTINGS.get("metrics", "json")
            : null;
        const prefs = {
          enabled,
          sites,
          playground:
            playground ??
            previous?.playground ??
            e.PLAYGROUND_ENABLED !== "false",
        };
        await e.SETTINGS.put("metrics", JSON.stringify(prefs));
        return reply({ ...prefs, editable: true });
      }
      const v = await e.SETTINGS.get("metrics", "json");
      return reply({
        editable: true,
        enabled: v?.enabled === true,
        sites: v?.sites === true,
        playground:
          typeof v?.playground === "boolean"
            ? v.playground
            : e.PLAYGROUND_ENABLED !== "false",
      });
    }
    if (req.method !== "GET") return reply({}, 405);
    if (url.pathname !== "/api/stats") {
      const asset = await e.UI.fetch(req);
      const r = new Response(asset.body, {
        status: asset.status,
        statusText: asset.statusText,
        headers: asset.headers,
      });
      r.headers.set("Cache-Control", "private, no-store");
      r.headers.set(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      );
      return r;
    }
    const range = url.searchParams.get("range");
    const span = new Map([
      ["1h", 3600],
      ["24h", 86400],
      ["7d", 604800],
    ]).get(range);
    if (!span) return reply({}, 400);
    const apps = e.DB
      ? (await e.DB.prepare("SELECT id,metric_key FROM apps ORDER BY id").all())
          .results
      : [];
    const id = url.searchParams.get("app");
    const filter = apps.find((a) => a.id === id)?.metric_key;
    if (id && !/^[a-f0-9]{24}$/.test(filter)) return reply({}, 400);
    const clause = id ? " AND blob6 = '" + filter + "'" : "";
    const step = span === 3600 ? 300 : span === 86400 ? 3600 : 21600;
    const end = Math.floor(Date.now() / 1000),
      start = end - span;
    if (!e.CF_ANALYTICS_TOKEN)
      return reply({
        start,
        step,
        count: span / step,
        data: [],
        apps: apps.map((a) => a.id),
        metricsAvailable: false,
      });
    if (!/^[a-f0-9]{32}$/i.test(e.CF_ACCOUNT_ID))
      return reply({ error: "analytics configuration" }, 503);
    const r = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        e.CF_ACCOUNT_ID +
        "/analytics_engine/sql",
      {
        method: "POST",
        // Reject non-2xx responses without following redirects on older Workers.
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
        headers: { Authorization: "Bearer " + e.CF_ANALYTICS_TOKEN },
        body: `SELECT intDiv(toUInt32(timestamp)-${start},${step}) AS bucket,blob1,blob2,blob3,blob4,SUM(_sample_interval) AS events FROM openclientcheck_events WHERE timestamp >= toDateTime(${start}) AND timestamp < toDateTime(${end})${clause} GROUP BY bucket,blob1,blob2,blob3,blob4 FORMAT JSON`,
      },
    );
    if (!r.ok) throw Error();
    const { data } = await r.json();
    if (!Array.isArray(data)) throw Error();
    return reply({
      start,
      step,
      count: span / step,
      data,
      apps: apps.map((a) => a.id),
    });
  } catch {
    return reply({ error: "service" }, 502);
  }
}
export default { fetch: (req, e) => handle(req, e) };
