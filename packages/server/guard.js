import { apiCheck, withSettings } from "./metrics.js";
import { staticPolicy } from "./policy.js";
import { verifier } from "./verify.js";

// appId, provider and action must come from trusted server configuration.
export function appGuard(
  env,
  {
    issuer,
    appId,
    provider = "turnstile",
    action,
    route = 0,
    keys,
    headerName,
    algorithms,
  },
) {
  if (!issuer || !appId) throw Error("Pin issuer and app ID");
  const limited = action === undefined ? undefined : { db: env.DB, action };
  const verify = verifier(issuer, appId, keys, {
    provider,
    limited,
    algorithms,
  });
  return async (request) => {
    try {
      let policy;
      if (env.DB) {
        const row = await env.DB.prepare(
          "SELECT mode,origins,provider,metric_key FROM apps WHERE id=? AND enabled=1",
        )
          .bind(appId)
          .first();
        if (!row || row.provider !== provider)
          return { allow: false, claims: null, result: "disabled" };
        policy = {
          MODE: row.mode,
          ORIGINS: row.origins,
          METRIC_KEY: row.metric_key,
        };
      } else {
        if (env.APP_ID !== appId) throw Error();
        policy = staticPolicy(env);
      }
      const settings = await withSettings({ ...env, ...policy });
      const origins = policy.ORIGINS.split(",").map((s) => s.trim());
      const checked = limited
        ? (token) =>
            verify(token, {
              origin: request.headers.get("Origin"),
              allowed: origins,
            })
        : verify;
      return await apiCheck(checked, settings, {
        mode: limited ? "enforce" : policy.MODE,
        origins,
        route,
        headerName,
      })(request);
    } catch {
      return { allow: false, claims: null, result: "unavailable" };
    }
  };
}
