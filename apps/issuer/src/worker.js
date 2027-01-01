import { cleanup } from "../../../packages/server/replay.js";
import { signingKeys } from "./ring.js";
import { providers } from "./providers.js";
import { appFor } from "./registry.js";
import { publicKey } from "./keys.js";
import { withSettings } from "../../../packages/server/metrics.js";
import { record, apiCheck } from "../../../packages/server/metrics.js";
import {
  SignJWT,
  importJWK,
  createLocalJWKSet,
  decodeProtectedHeader,
} from "jose";
import { verifier } from "../../../packages/server/verify.js";
import { DEFAULT_TTL } from "../../../packages/server/policy.js";
import { admitIngress, admitExchange, admissionResponse } from "./traffic.js";

const local = "http://localhost:8787";
const ttl = DEFAULT_TTL;
const apiPaths = new Set([
  "/exchange",
  "/protected",
  "/config",
  "/.well-known/jwks.json",
]);
// Cache only the derived in-isolate key material, never a stale key-ring lookup.
let currentKeyset;
async function keyset(env) {
  const { key, extra } = await signingKeys(env);
  const identity = JSON.stringify([env.ISSUER, key, extra]);
  if (currentKeyset?.identity === identity) return currentKeyset;
  const primary = await publicKey(key);
  const jwks = { keys: [primary] };
  if (extra) jwks.keys.push(await publicKey(extra));
  const entry = {
    identity,
    key,
    kid: primary.kid,
    alg: primary.alg,
    jwks,
    imported: null,
  };
  currentKeyset = entry;
  return entry;
}
async function signingKey(entry) {
  if (!entry.imported) entry.imported = await importJWK(entry.key, entry.alg);
  return entry.imported;
}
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
    try {
      return await route(req, env);
    } catch {
      return admissionResponse(req, 503);
    }
  },
};
async function playgroundEnabled(e) {
  const fallback = e.PLAYGROUND_ENABLED !== "false";
  if (!e.SETTINGS) return fallback;
  try {
    const v = await e.SETTINGS.get("metrics", "json");
    return typeof v?.playground === "boolean" ? v.playground : fallback;
  } catch {
    // The optional playground must not reappear if settings cannot be read.
    return false;
  }
}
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
  if (!(await admitIngress(e, req))) return admissionResponse(req, 429);
  if (
    (path === "/protected" || !apiPaths.has(path)) &&
    !(await playgroundEnabled(e))
  )
    return admissionResponse(req, 404, "not_found");
  const playgroundApp = e.PLAYGROUND_APP_ID;
  if (playgroundApp && !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(playgroundApp))
    return admissionResponse(req, 503, "configuration");
  if (!apiPaths.has(path)) {
    if (req.method !== "GET" && req.method !== "HEAD")
      return admissionResponse(req, 404, "not_found");
    if (
      playgroundApp &&
      ["/", "/index.html"].includes(path) &&
      url.searchParams.get("appId") !== playgroundApp
    ) {
      const destination = new URL("/", e.ISSUER);
      destination.searchParams.set("appId", playgroundApp);
      return new Response(null, {
        status: 302,
        headers: { Location: destination.href, "Cache-Control": "no-store" },
      });
    }
    return e.ASSETS.fetch(req);
  }
  // Reject malformed exchanges before reading the app registry or calling a provider.
  if (origin) {
    try {
      const u = new URL(origin);
      if (
        origin.length > 400 ||
        u.origin !== origin ||
        !(
          u.protocol === "https:" ||
          (u.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(u.hostname))
        )
      )
        return admissionResponse(req, 403, "origin");
    } catch {
      return admissionResponse(req, 403, "origin");
    }
  }
  let body;
  const appId =
    url.searchParams.get("appId") ??
    (path === "/protected" ? playgroundApp : undefined) ??
    e.APP_ID;
  if (path === "/protected" && playgroundApp && appId !== playgroundApp)
    return admissionResponse(req, 403, "app");
  if (
    path !== "/.well-known/jwks.json" &&
    !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(appId ?? "")
  )
    return admissionResponse(req, 403, "app");
  if (path === "/exchange" && req.method !== "OPTIONS") {
    if (req.method !== "POST") return admissionResponse(req, 405, "method");
    if (
      !origin ||
      !req.headers.get("Content-Type")?.startsWith("application/json")
    )
      return admissionResponse(req, 400, "invalid_request");
    body = await readProof(req);
    if (body === undefined) return admissionResponse(req, 413, "size");
    if (
      body?.appId !== appId ||
      typeof body?.response !== "string" ||
      !body.response ||
      body.response.length > 2048
    )
      return admissionResponse(req, 400, "invalid_request");
  } else if (
    path !== "/exchange" &&
    req.method !== "GET" &&
    req.method !== "OPTIONS"
  ) {
    return admissionResponse(req, 405, "method");
  }
  if (path === "/.well-known/jwks.json")
    return Response.json((await keyset(e)).jwks, {
      headers: { "Cache-Control": "public, max-age=300" },
    });

  e = await appFor(e, appId);
  if (!e) return admissionResponse(req, 403, "app");
  const allowed = e.ORIGINS.split(",").map((s) => s.trim());
  const headers = { "Cache-Control": "no-store", Vary: "Origin" };
  // Do not query optional metrics settings on rejected traffic. If KV is bound,
  // skip telemetry until the deployment preference has been read.
  let metricsReady = !e.SETTINGS;
  const reply = (body, status = 200) => {
    if (metricsReady && path === "/exchange" && req.method !== "OPTIONS") {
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
    if (status === 429) headers["Retry-After"] = "60";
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
      "Access-Control-Expose-Headers": "Retry-After",
      "Access-Control-Max-Age": "600",
    });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (path === "/config") {
    e = await withSettings(e);
    // Public metadata, but keep origin-dependent responses private to the browser.
    headers["Cache-Control"] = "private, max-age=60";
    return reply({
      siteKey: provider === "turnstile" ? e.SITE_KEY : undefined,
      provider,
      appId: e.APP_ID,
      autoRefresh: e.AUTO_REFRESH === true,
      ttl: e.TTL ?? ttl,
      metrics: e.METRICS_ENABLED === "true" && !!e.METRICS,
    });
  }
  if (path === "/protected") {
    e = await withSettings(e);
    const { jwks } = await keyset(e);
    const check = apiCheck(
      verifier(e.ISSUER, e.APP_ID, createLocalJWKSet(jwks), { provider }),
      e,
      { route: 1, origins: allowed, mode: e.MODE ?? "enforce" },
    );
    const { claims, allow } = await check(req);
    if (!claims && allow) return reply({ verified: false, mode: "monitor" });
    if (!claims) return reply({ error: "unauthorized" }, 401);
    // Inspect only the exact token that just passed signature and app policy verification.
    // This is a public playground diagnostic, not a claim or a trust decision.
    const token = req.headers.get("X-App-Check");
    const { alg: algorithm } = decodeProtectedHeader(token);
    return reply({
      verified: true,
      app: claims.aud,
      expires: claims.exp,
      signature: {
        algorithm,
        tokenBytes: new TextEncoder().encode(token).byteLength,
      },
    });
  }
  if (!(await admitExchange(e, req)))
    return reply({ error: "rate_limit" }, 429);
  e = await withSettings(e);
  metricsReady = true;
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
  const keys = await keyset(e);
  const { kid } = keys;
  const token = await new SignJWT({
    origin,
    provider: selected,
    ...(limited ? { action: body.action } : {}),
  })
    .setProtectedHeader({
      alg: keys.alg,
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
    .sign(await signingKey(keys));
  return reply({
    token,
    expiresIn: lifetime,
    autoRefresh: e.AUTO_REFRESH === true,
  });
}
