import { cleanup } from "./replay.js";
import { signingKeys } from "./ring.js";
import { providers } from "./providers.js";
import { appFor } from "./registry.js";
import { publicKey } from "./keys.js";
import { withSettings } from "./metrics.js";
import { record, apiCheck } from "./metrics.js";
import { SignJWT, importJWK, createLocalJWKSet } from "jose";
import { verifier } from "./verify.js";

const local = "http://localhost:8787";
const ttl = 600;
async function readProof(req) {
  if (Number(req.headers.get("Content-Length")) > 4096) return undefined;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const data = new Uint8Array(4096);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > data.length) {
        void reader.cancel().catch(() => {});
        return undefined;
      }
      data.set(value, size);
      size += value.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(data.subarray(0, size)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
export default {
  async scheduled(_, env) {
    await cleanup(env);
  },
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
    (!e.SIGNING_KEY && e.KEY_MODE !== "managed") ||
    (url.origin !== local && url.protocol !== "https:")
  )
    return Response.json({ error: "configuration" }, { status: 503 });
  if (
    !["/exchange", "/protected", "/config", "/.well-known/jwks.json"].includes(
      path,
    )
  )
    return e.ASSETS.fetch(req);
  async function keyset(env) {
    const { key, extra } = await signingKeys(env);
    const primary = await publicKey(key),
      kid = primary.kid;
    const jwks = { keys: [primary] };
    if (extra) jwks.keys.push(await publicKey(extra));
    return { key, kid, jwks };
  }
  if (path === "/.well-known/jwks.json")
    return Response.json((await keyset(e)).jwks, {
      headers: { "Cache-Control": "public, max-age=300" },
    });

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
  const provider = e.PROVIDER ?? "turnstile";
  if (!e.APP_ID || provider === "debug" || !providers.get(provider)?.ready(e))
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
      siteKey: provider === "turnstile" ? e.SITE_KEY : undefined,
      provider,
      appId: e.APP_ID,
      autoRefresh: e.AUTO_REFRESH === true,
      ttl: e.TTL ?? ttl,
      metrics: e.METRICS_ENABLED === "true" && !!e.METRICS,
    });
  if (path === "/protected") {
    const { jwks } = await keyset(e);
    const check = apiCheck(
      verifier(e.ISSUER, e.APP_ID, createLocalJWKSet(jwks), { provider }),
      e,
      { route: 1, origins: allowed, mode: e.MODE ?? "enforce" },
    );
    const { claims, allow } = await check(req);
    if (!claims && allow) return reply({ verified: false, mode: "monitor" });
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
  const limiter =
    e.RPM === 10 ? e.LIMIT_LOW : e.RPM === 60 ? e.LIMIT_HIGH : e.LIMIT;
  if (!limiter) return reply({ error: "configuration" }, 503);
  if (
    !(await limiter.limit({ key: e.APP_ID + ":" + (ip || "unknown") })).success
  )
    return reply({ error: "rate_limit" }, 429);
  const body = await readProof(req);
  if (body === undefined) return reply({ error: "size" }, 413);
  if (
    body?.appId !== e.APP_ID ||
    typeof body?.response !== "string" ||
    !body.response ||
    body.response.length > 2048
  )
    return reply({ error: "invalid_request" }, 400);
  const debug = Object.hasOwn(body, "debugToken");
  if (Object.hasOwn(body, "provider") && body.provider !== provider)
    return reply({ error: "invalid_request" }, 400);
  const limited = Object.hasOwn(body, "action");
  if (
    limited &&
    (!e.DB ||
      debug ||
      typeof body.action !== "string" ||
      !/^[-a-zA-Z0-9_.:]{1,64}$/.test(body.action))
  )
    return reply({ error: "invalid_request" }, 400);
  const selected = debug ? "debug" : provider;
  const adapter = providers.get(selected);
  if (!adapter.ready(e)) return reply({ error: "challenge" }, 403);
  const decision = await adapter.verify(e, {
    origin,
    response: body.response,
    debugToken: body.debugToken,
  });
  if (decision !== true)
    return decision === "provider"
      ? reply({ error: "provider" }, 503)
      : reply(
          {
            error: ["action", "hostname"].includes(decision)
              ? decision
              : "challenge",
          },
          403,
        );
  const lifetime = limited ? 60 : debug ? 120 : (e.TTL ?? ttl);
  const { key, kid } = await keyset(e);
  const token = await new SignJWT({
    origin,
    provider: selected,
    ...(limited ? { action: body.action } : {}),
  })
    .setProtectedHeader({
      alg: "ES256",
      kid,
      typ: limited
        ? "openclientcheck-limited+jwt"
        : selected === "turnstile"
          ? "openclientcheck+jwt"
          : "openclientcheck-" + selected + "+jwt",
    })
    .setIssuer(e.ISSUER)
    .setAudience(e.APP_ID)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(lifetime + "s")
    .sign(await importJWK(key, "ES256"));
  return reply({
    token,
    expiresIn: lifetime,
    autoRefresh: e.AUTO_REFRESH === true,
  });
}
