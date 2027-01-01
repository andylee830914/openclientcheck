import { verificationAlgorithms } from "./algorithms.js";
import { consume } from "./replay.js";
import { createRemoteJWKSet, jwtVerify } from "jose";

export function verifier(
  issuer,
  appId,
  keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer)),
  { debugOnly = false, provider = "turnstile", limited, algorithms } = {},
) {
  if (!["turnstile", "custom"].includes(provider))
    throw Error("Unknown provider");
  if (
    limited !== undefined &&
    (!limited?.db ||
      debugOnly ||
      typeof limited.action !== "string" ||
      !/^[-a-zA-Z0-9_.:]{1,64}$/.test(limited.action))
  )
    throw Error("Invalid limited-use policy");
  const acceptedAlgorithms = verificationAlgorithms(algorithms);
  const expected = debugOnly ? "debug" : provider;
  return async (token, context) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: appId,
      algorithms: acceptedAlgorithms,
      typ: limited
        ? "openclientcheck-limited+jwt"
        : expected === "turnstile"
          ? "openclientcheck+jwt"
          : "openclientcheck-" + expected + "+jwt",
      requiredClaims: ["exp", "iat", "jti", "origin"],
      maxTokenAge: limited ? "60s" : debugOnly ? "120s" : "1h",
    });
    // v0.3 and earlier had no provider claim and issued only Turnstile tokens.
    if ((payload.provider ?? "turnstile") !== expected)
      throw Error("Provider mismatch");
    if (limited) {
      if (payload.provider !== expected || payload.action !== limited.action)
        throw Error("Action or provider mismatch");
      if (
        context &&
        ((context.origin && context.origin !== payload.origin) ||
          !context.allowed.includes(payload.origin))
      )
        throw Object.assign(Error("Origin mismatch"), {
          code: "ORIGIN_MISMATCH",
        });
      await consume(limited.db, payload);
    }
    return payload;
  };
}
