import { createRemoteJWKSet, jwtVerify } from "jose";

export function verifier(
  issuer,
  appId,
  keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer)),
  { debugOnly = false, provider = "turnstile" } = {},
) {
  if (!["turnstile", "custom"].includes(provider))
    throw Error("Unknown provider");
  const expected = debugOnly ? "debug" : provider;
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: appId,
      algorithms: ["ES256"],
      typ:
        expected === "turnstile"
          ? "edgecheck+jwt"
          : "edgecheck-" + expected + "+jwt",
      requiredClaims: ["exp", "iat", "jti", "origin"],
      maxTokenAge: "10m",
    });
    // v0.3 and earlier had no provider claim and issued only Turnstile tokens.
    if ((payload.provider ?? "turnstile") !== expected)
      throw Error("Provider mismatch");
    return payload;
  };
}
