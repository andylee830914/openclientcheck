import { createPublicKey, verify } from "node:crypto";
import { httpsOrigin } from "./install-config.js";

const teamDomain =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const audPattern = /^[a-f0-9]{64}$/i;
const invalid = () =>
  Error(
    "Access metadata could not be verified; use the manual Access issuer and AUD setup.",
  );

export function accessValues(issuer, audience) {
  if (
    typeof issuer !== "string" ||
    !issuer.startsWith("https://") ||
    !teamDomain.test(issuer.slice("https://".length)) ||
    typeof audience !== "string" ||
    !audPattern.test(audience)
  ) {
    throw Error(
      "Enter the exact HTTPS Cloudflare Access team domain and 64-character Application AUD tag",
    );
  }
  return { ACCESS_ISSUER: issuer, ACCESS_AUD: audience };
}

// Inspired by the signed Access discovery used by cloudflared GetAppInfo.
// No Access API token, login cookie or redirect is sent to the deployment.
// Decoded claims are *not* trusted until signature and hostname validation.
export async function discoverAccess(
  origin,
  { fetcher = fetch, now = Date.now } = {},
) {
  if (!httpsOrigin(origin) || new URL(origin).port)
    throw Error("Admin origin must be exact HTTPS");
  const hostname = new URL(origin).hostname;
  const response = await fetcher(origin + "/", {
    method: "HEAD",
    redirect: "manual",
    credentials: "omit",
    headers: { "cf-access-metadata-request": "true" },
    signal: AbortSignal.timeout(10000),
  });
  const token = response.headers.get("cf-access-metadata");
  if (!token)
    throw Error(
      "No Access metadata; enable Access for All traffic on the Admin Worker, then retry",
    );
  try {
    if (
      token.length > 16384 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
    )
      throw invalid();
    const [a, b, c] = token.split(".");
    const header = JSON.parse(Buffer.from(a, "base64url").toString("utf8"));
    const unverified = JSON.parse(Buffer.from(b, "base64url").toString("utf8"));
    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" ||
      !header.kid ||
      header.kid.length > 256 ||
      typeof unverified.auth_domain !== "string" ||
      !teamDomain.test(unverified.auth_domain)
    )
      throw invalid();
    const issuer = "https://" + unverified.auth_domain;
    const keyResponse = await fetcher(issuer + "/cdn-cgi/access/certs", {
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(10000),
    });
    if (!keyResponse.ok) throw invalid();
    const raw = await keyResponse.text();
    if (raw.length > 262144) throw invalid();
    const { keys } = JSON.parse(raw);
    if (!Array.isArray(keys) || keys.length > 64) throw invalid();
    const matches = keys.filter(
      (key) =>
        key?.kid === header.kid &&
        key.kty === "RSA" &&
        (!key.alg || key.alg === "RS256") &&
        (!key.use || key.use === "sig"),
    );
    if (
      matches.length !== 1 ||
      !verify(
        "RSA-SHA256",
        Buffer.from(a + "." + b),
        createPublicKey({ key: matches[0], format: "jwk" }),
        Buffer.from(c, "base64url"),
      )
    )
      throw invalid();
    const current = now() / 1000;
    if (
      unverified.type !== "match" ||
      typeof unverified.hostname !== "string" ||
      unverified.hostname.toLowerCase() !== hostname ||
      !Number.isSafeInteger(unverified.iat) ||
      unverified.iat <= 0 ||
      unverified.iat < current - 86400 ||
      unverified.iat > current + 300 ||
      (unverified.exp !== undefined &&
        (!Number.isSafeInteger(unverified.exp) || unverified.exp <= current)) ||
      (unverified.nbf !== undefined &&
        (!Number.isSafeInteger(unverified.nbf) ||
          unverified.nbf > current + 300))
    )
      throw invalid();
    return accessValues(issuer, unverified.aud);
  } catch {
    throw invalid();
  }
}
