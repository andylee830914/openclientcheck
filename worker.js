import { appFor, checkDebug } from "./registry.js";
import { publicKey } from "./keys.js";
import { withSettings } from "./metrics.js";
import { record, apiCheck } from "./metrics.js";
import { SignJWT, importJWK, createLocalJWKSet } from "jose";
import { verifier } from "./verify.js";

const local = "http://localhost:8787";
const ttl = 600;
export default {
  async fetch(req, env) {
    if (
      ["/exchange", "/protected", "/config"].includes(new URL(req.url).pathname)
    )
      env = await withSettings(env);
    try {
      return await route(req, env);
    } catch {
      if (new URL(req.url).pathname === "/exchange" && req.method !== "OPTIONS")
        record(env, "issuer", "unavailable");
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
  },
};
async function route(req, e) {
  const url = new URL(req.url),
    path = url.pathname;
  const origin = req.headers.get("Origin");
  if (
    url.origin !== e.ISSUER ||
    !e.SIGNING_KEY ||
    (url.origin !== local && url.protocol !== "https:")
  )
    return Response.json({ error: "configuration" }, { status: 503 });
  const key = JSON.parse(e.SIGNING_KEY);
  const primary = await publicKey(key),
    kid = primary.kid;
  const jwks = { keys: [primary] };
  if (e.EXTRA_PUBLIC_KEY)
    jwks.keys.push(await publicKey(JSON.parse(e.EXTRA_PUBLIC_KEY)));
  if (path === "/.well-known/jwks.json")
    return Response.json(jwks, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  if (!["/exchange", "/protected", "/config"].includes(path))
    return e.ASSETS.fetch(req);

  e = await appFor(e, url.searchParams.get("appId") ?? e.APP_ID);
  if (!e) return Response.json({ error: "app" }, { status: 403 });
  const allowed = e.ORIGINS.split(",").map((s) => s.trim());
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  const reply = (body, status = 200) => {
    if (path === "/exchange" && req.method !== "OPTIONS") {
      const site =
        e.METRICS_SITES === "true" && status === 200
          ? allowed.indexOf(origin) + 1
          : 0;
      record(
        e,
        "issuer",
        status === 200 ? "issued" : body.error,
        "enforce",
        0,
        site,
      );
    }
    return Response.json(body, { status, headers });
  };
  if (
    !e.APP_ID ||
    !e.TURNSTILE_SECRET ||
    !e.SITE_KEY ||
    (url.origin !== local &&
      (/^[123]x000000/.test(e.TURNSTILE_SECRET) ||
        e.TURNSTILE_SECRET === "REPLACE"))
  )
    return reply({ error: "configuration" }, 503);
  if (origin && !allowed.includes(origin))
    return reply({ error: "origin" }, 403);
  if (origin)
    Object.assign(headers, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type, X-App-Check",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (path === "/config")
    return reply({
      siteKey: e.SITE_KEY,
      appId: e.APP_ID,
      metrics: e.METRICS_ENABLED === "true" && !!e.METRICS,
    });
  if (path === "/protected") {
    const check = apiCheck(
      verifier(e.ISSUER, e.APP_ID, createLocalJWKSet(jwks)),
      e,
      { route: 1, origins: allowed },
    );
    const { claims } = await check(req);
    if (!claims) return reply({ error: "unauthorized" }, 401);
    return reply({ verified: true, app: claims.aud, expires: claims.exp });
  }
  if (req.method !== "POST") return reply({ error: "method" }, 405);
  if (
    !origin ||
    !req.headers.get("Content-Type")?.startsWith("application/json")
  )
    return reply({ error: "invalid_request" }, 400);
  const ip = req.headers.get("CF-Connecting-IP");
  if (!(await e.LIMIT.limit({ key: ip || "unknown" })).success)
    return reply({ error: "rate_limit" }, 429);
  if (Number(req.headers.get("Content-Length") ?? Infinity) > 4096)
    return reply({ error: "size" }, 413);
  const body = await req.json().catch(() => null);
  if (
    body?.appId !== e.APP_ID ||
    typeof body?.response !== "string" ||
    !body.response ||
    body.response.length > 2048
  )
    return reply({ error: "invalid_request" }, 400);
  const debug = Object.hasOwn(body, "debugToken");
  if (debug) {
    if (!(await checkDebug(e, body.debugToken)))
      return reply({ error: "challenge" }, 403);
  } else {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: e.TURNSTILE_SECRET,
          response: body.response,
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return reply({ error: "provider" }, 503);
    const result = await res.json();
    const dummy =
      url.origin === local &&
      e.TURNSTILE_SECRET === "1x0000000000000000000000000000000AA";
    if (result.success !== true) return reply({ error: "challenge" }, 403);
    if (!dummy && result.hostname !== new URL(origin).hostname)
      return reply({ error: "hostname" }, 403);
    if (!dummy && result.action !== "edgecheck")
      return reply({ error: "action" }, 403);
  }
  const lifetime = debug ? 120 : ttl;
  const token = await new SignJWT({
    origin,
    provider: debug ? "debug" : "turnstile",
  })
    .setProtectedHeader({
      alg: "ES256",
      kid,
      typ: debug ? "edgecheck-debug+jwt" : "edgecheck+jwt",
    })
    .setIssuer(e.ISSUER)
    .setAudience(e.APP_ID)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(lifetime + "s")
    .sign(await importJWK(key, "ES256"));
  return reply({ token, expiresIn: lifetime });
}
