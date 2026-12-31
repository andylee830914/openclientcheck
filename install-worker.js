import worker from "./worker.js";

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
