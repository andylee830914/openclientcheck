import {
  staticPolicy,
  validPolicy,
  DEFAULT_TTL,
  legacyProfile,
} from "../../../packages/server/policy.js";
import { base64url } from "jose";
const digest = async (s) =>
  base64url.encode(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
  );
const validId = (id) =>
  typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(id);
function validOrigin(s) {
  try {
    const u = new URL(s);
    return (
      u.origin === s &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(u.hostname)))
    );
  } catch {
    return false;
  }
}
export async function appFor(e, id) {
  if (!e.DB) return !id || id === e.APP_ID ? staticPolicy(e) : null;
  if (!validId(id)) return null;
  const app = await e.DB.prepare("SELECT * FROM apps WHERE id=? AND enabled=1")
    .bind(id)
    .first();
  if (!app) return null;
  const secrets = JSON.parse(e.APP_CREDENTIALS || "{}");
  const pair = Object.hasOwn(secrets, id) ? secrets[id] : {};
  return {
    ...e,
    APP_ID: id,
    PROVIDER: app.provider,
    ORIGINS: app.origins,
    SITE_KEY: pair.siteKey,
    TURNSTILE_SECRET: pair.secret,
    DEBUG: !!app.debug,
    REVISION: app.revision,
    TTL: app.ttl,
    MODE: app.mode,
    AUTO_REFRESH: !!app.refresh,
    RATE_PROFILE: app.rate_profile ?? legacyProfile(app.rpm),
    METRIC_KEY: app.metric_key,
  };
}
export async function checkDebug(e, raw) {
  if (
    !e.DB ||
    !e.DEBUG ||
    typeof raw !== "string" ||
    !/^occ_[\w-]{43}$/.test(raw)
  )
    return false;
  return !!(await e.DB.prepare(
    "SELECT id FROM debug_tokens WHERE app=? AND digest=? AND expires>?",
  )
    .bind(e.APP_ID, await digest(raw), Date.now())
    .first());
}
export async function manage(req, e, reply) {
  if (!e.DB) return reply({ managed: false, apps: [], tokens: [] });
  const db = e.DB;
  if (req.method === "GET") {
    const [apps, tokens] = await db.batch([
      db.prepare("SELECT * FROM apps ORDER BY id"),
      db
        .prepare(
          "SELECT app,id,expires FROM debug_tokens WHERE expires>? ORDER BY expires",
        )
        .bind(Date.now()),
    ]);
    return reply({
      managed: true,
      apps: apps.results.map(({ rpm, rate_profile, ...app }) => ({
        ...app,
        rate_profile: rate_profile ?? legacyProfile(rpm),
      })),
      tokens: tokens.results,
      traffic: e.TRAFFIC_LIMITS ?? null,
    });
  }
  if (
    req.method !== "PUT" ||
    req.headers.get("Origin") !== new URL(req.url).origin ||
    req.headers.get("Content-Type") !== "application/json"
  )
    return reply({}, 403);
  const body = await req.json().catch(() => null);
  if (!validId(body?.id)) return reply({}, 400);
  const { id, op, revision, enabled, debug, origins } = body;
  if (op === "save") {
    const {
      ttl = DEFAULT_TTL,
      refresh = false,
      mode = "enforce",
      rate_profile = "standard",
    } = body;
    if (!validPolicy({ ttl, rate_profile, refresh, mode }))
      return reply({}, 400);
    const provider = body.provider ?? "turnstile";
    if (!["custom", "turnstile"].includes(provider)) return reply({}, 400);
    if (
      typeof enabled !== "boolean" ||
      typeof debug !== "boolean" ||
      typeof origins !== "string" ||
      origins.length > 4096 ||
      !Number.isSafeInteger(revision)
    )
      return reply({}, 400);
    const list = [...new Set(origins.split(",").map((x) => x.trim()))];
    if (!list.every(validOrigin) || list.length > 99) return reply({}, 400);
    const result =
      revision === 0
        ? await db
            .prepare(
              "INSERT OR IGNORE INTO apps(id,origins,enabled,debug,provider,ttl,refresh,mode,rate_profile,metric_key) VALUES(?,?,?,?,?,?,?,?,?,lower(hex(randomblob(12))))",
            )
            .bind(
              id,
              list.join(","),
              +enabled,
              +debug,
              provider,
              ttl,
              +refresh,
              mode,
              rate_profile,
            )
            .run()
        : await db
            .prepare(
              "UPDATE apps SET origins=?,enabled=?,debug=?,provider=?,ttl=?,refresh=?,mode=?,rate_profile=?,revision=revision+1 WHERE id=? AND revision=?",
            )
            .bind(
              list.join(","),
              +enabled,
              +debug,
              provider,
              ttl,
              +refresh,
              mode,
              rate_profile,
              id,
              revision,
            )
            .run();
    return reply({}, result.meta.changes ? 200 : 409);
  }
  if (op === "issue" && Number.isSafeInteger(revision)) {
    const secret =
      "occ_" + base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
    const expires = Date.now() + 3600000;
    const result = await db
      .prepare(
        "INSERT INTO debug_tokens(id,app,digest,expires) SELECT ?,id,?,? FROM apps WHERE id=? AND revision=? AND debug=1 AND enabled=1",
      )
      .bind(crypto.randomUUID(), await digest(secret), expires, id, revision)
      .run();
    return result.meta.changes ? reply({ secret, expires }) : reply({}, 409);
  }
  if (op === "revoke" && typeof body.token === "string") {
    await db
      .prepare("DELETE FROM debug_tokens WHERE id=? AND app=?")
      .bind(body.token, id)
      .run();
    return reply({});
  }
  return reply({}, 400);
}
