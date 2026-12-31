import { createRequestVerifier } from "@openclientcheck/server";

/** Enforce app attestation before the route executes. Handle authentication,
 * authorization and CORS separately. This middleware intentionally fails closed. */
export function openClientCheck(options) {
  const verify = createRequestVerifier(options);
  return async (context, next) => {
    let claims;
    try {
      claims = await verify(context.req.raw);
    } catch {
      return context.json({ error: "App check required" }, 401);
    }
    context.set("openclientcheck", claims);
    return next();
  };
}
