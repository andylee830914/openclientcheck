import { createRequestVerifier } from "@edgecheck/server";

/** Enforce app attestation before the route executes. Handle authentication,
 * authorization and CORS separately. This middleware intentionally fails closed. */
export function edgeCheck(options) {
  const verify = createRequestVerifier(options);
  return async (context, next) => {
    let claims;
    try {
      claims = await verify(context.req.raw);
    } catch {
      return context.json({ error: "App check required" }, 401);
    }
    context.set("edgecheck", claims);
    return next();
  };
}
