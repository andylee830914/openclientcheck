import { createRemoteJWKSet, jwtVerify } from "jose";

export function verifier(
  issuer,
  appId,
  keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer)),
  { debugOnly = false } = {},
) {
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: appId,
      algorithms: ["ES256"],
      typ: debugOnly ? "edgecheck-debug+jwt" : "edgecheck+jwt",
      requiredClaims: ["exp", "iat", "jti", "origin"],
      maxTokenAge: "10m",
    });
    return payload;
  };
}
