import worker from "./worker.js";

export function managedInstallEnv(env) {
  if (
    !env.KEY_DB ||
    !/^[a-f0-9]{64}$/i.test(env.KEY_WRAP_SECRET || "") ||
    env.KEY_MODE ||
    env.SIGNING_KEY ||
    env.EXTRA_PUBLIC_KEY
  )
    throw Error(
      "Fresh managed installer requires a dedicated key database and wrapping secret; use the adoption guide for existing signing keys",
    );
  return { ...env, KEY_MODE: "managed", KEY_BOOTSTRAP: true };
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
    });
  },
};
