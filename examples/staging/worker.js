import worker from "../../apps/issuer/src/worker.js";
import { admissionResponse } from "../../apps/issuer/src/traffic.js";
import { appGuard } from "@openclientcheck/server";
import { signingKeys } from "../../apps/issuer/src/ring.js";
import { publicKey } from "../../apps/issuer/src/keys.js";
import { createLocalJWKSet } from "jose";

const STAGING_ORIGIN =
  /^https:\/\/openclientcheck-stg-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;

export default {
  scheduled: worker.scheduled,
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      env.STAGING_ONLY !== "true" ||
      !STAGING_ORIGIN.test(env.ISSUER || "") ||
      url.origin !== env.ISSUER ||
      env.APP_ID !== "staging-viewer"
    ) {
      return new Response("Staging configuration required", { status: 503 });
    }
    // A coarse staging-only limit runs before catalog/settings/key lookups.
    if (
      [
        "/exchange",
        "/config",
        "/protected",
        "/staging/info",
        "/staging/compat",
        "/staging/limited",
      ].includes(url.pathname)
    ) {
      if (!env.LIMIT_STAGING)
        return new Response("Staging rate limit unavailable", { status: 503 });
      let decision;
      try {
        decision = await env.LIMIT_STAGING.limit({
          key: request.headers.get("CF-Connecting-IP") || "unknown",
        });
      } catch {
        return new Response("Staging rate limit unavailable", { status: 503 });
      }
      if (!decision)
        return new Response("Staging rate limit unavailable", { status: 503 });
      if (!decision.success) return admissionResponse(request, 429);
    }
    if (url.pathname === "/staging/info") {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      return Response.json(
        { managed: !!env.DB },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const limited = url.pathname === "/staging/limited";
    if (limited || url.pathname === "/staging/compat") {
      const reply = (data, status) =>
        Response.json(data, {
          status,
          headers: { "Cache-Control": "no-store" },
        });
      if (limited && !env.DB)
        return reply({ error: "Managed mode required" }, 404);
      if (request.method !== (limited ? "POST" : "GET"))
        return reply({ error: "Method not allowed" }, 405);
      if (!request.headers.get("X-Firebase-AppCheck"))
        return reply({ verified: false, result: "missing" }, 401);
      try {
        const { key, extra } = await signingKeys(env);
        const jwks = { keys: [await publicKey(key)] };
        if (extra) jwks.keys.push(await publicKey(extra));
        const check = appGuard(env, {
          issuer: env.ISSUER,
          appId: "staging-viewer",
          headerName: "X-Firebase-AppCheck",
          provider: "turnstile",
          keys: createLocalJWKSet(jwks),
          ...(limited ? { action: "staging.replay" } : {}),
        });
        const decision = await check(request);
        return reply(
          {
            verified: decision.allow && !!decision.claims,
            result: decision.result,
          },
          decision.allow && decision.claims ? 200 : 401,
        );
      } catch {
        return reply({ error: "Staging verification unavailable" }, 503);
      }
    }
    return worker.fetch(request, env);
  },
};
