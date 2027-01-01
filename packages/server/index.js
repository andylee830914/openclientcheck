export { SIGNING_ALGORITHMS, DEFAULT_SIGNING_ALGORITHM } from "./algorithms.js";
export { verifier } from "./verify.js";
export { appGuard } from "./guard.js";
export { apiCheck, record, withSettings } from "./metrics.js";
import { verifier } from "./verify.js";
import { appCheckHeader } from "./header.js";

/** Verify a Request against a server-pinned app and nonempty exact origin allowlist. */
export function createRequestVerifier({
  issuer,
  appId,
  origins,
  keys,
  provider = "turnstile",
  debugOnly = false,
  limited,
  headerName,
  algorithms,
}) {
  if (!issuer || !appId || !Array.isArray(origins) || !origins.length)
    throw Error("Pin issuer, app ID and allowed origins");
  const url = new URL(issuer);
  const trustedOrigin = (value) => {
    try {
      const u = new URL(value);
      return (
        u.origin === value &&
        (u.protocol === "https:" ||
          (u.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(u.hostname)))
      );
    } catch {
      return false;
    }
  };
  if (
    !trustedOrigin(url.origin) ||
    url.origin !== issuer ||
    !origins.every(trustedOrigin)
  )
    throw Error("Use exact trusted origins");
  const allowed = [...origins];
  const credentialHeader = appCheckHeader(headerName);
  const verify = verifier(issuer, appId, keys, {
    provider,
    debugOnly,
    limited,
    algorithms,
  });
  return async (request) => {
    const token = request.headers.get(credentialHeader);
    const origin = request.headers.get("Origin");
    if (!token) throw Error("Missing token");
    if (origin && !allowed.includes(origin)) throw Error("Origin mismatch");
    // The verifier checks origin before atomic consumption for limited tokens.
    const claims = await verify(token, { origin, allowed });
    if (
      !allowed.includes(claims.origin) ||
      (origin && origin !== claims.origin)
    )
      throw Error("Origin mismatch");
    return claims;
  };
}
