import {
  calculateJwkThumbprint,
  generateKeyPair,
  exportJWK,
  base64url,
} from "jose";
import {
  DEFAULT_SIGNING_ALGORITHM,
  SIGNING_ALGORITHMS,
} from "../../../packages/server/algorithms.js";

const pqSizes = { "ML-DSA-44": 1312, "ML-DSA-65": 1952, "ML-DSA-87": 2592 };
function bytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value))
    throw Error("Invalid key");
  const decoded = base64url.decode(value);
  if (!decoded.length || base64url.encode(decoded) !== value)
    throw Error("Invalid key");
  return decoded;
}
export function signingAlgorithm(key) {
  if (key?.kty === "RSA" && (key.alg === undefined || key.alg === "RS256"))
    return "RS256";
  if (key?.kty === "AKP" && Object.hasOwn(pqSizes, key.alg)) return key.alg;
  throw Error("Unsupported signing key");
}
export function isPrivateKey(key) {
  return signingAlgorithm(key) === "RS256"
    ? typeof key.d === "string" && !!key.d
    : typeof key.priv === "string" && !!key.priv;
}
export async function publicKey(key) {
  const alg = signingAlgorithm(key);
  let jwk;
  if (alg === "RS256") {
    const n = bytes(key.n),
      e = bytes(key.e);
    const bits = (n.length - 1) * 8 + Math.floor(Math.log2(n[0])) + 1;
    if (
      !n[0] ||
      bits < 2048 ||
      bits > 4096 ||
      e.length > 4 ||
      !e[0] ||
      !(e.at(-1) & 1) ||
      (e.length === 1 && e[0] < 3)
    )
      throw Error("Invalid RSA key");
    jwk = { kty: "RSA", n: key.n, e: key.e };
  } else {
    if (bytes(key.pub).length !== pqSizes[alg])
      throw Error("Invalid ML-DSA key");
    jwk = { kty: "AKP", alg, pub: key.pub };
  }
  return { ...jwk, kid: await calculateJwkThumbprint(jwk), use: "sig", alg };
}
export async function generateSigningKey(
  algorithm = DEFAULT_SIGNING_ALGORITHM,
) {
  if (!SIGNING_ALGORITHMS.includes(algorithm))
    throw Error("Unsupported signing algorithm");
  const { privateKey } = await generateKeyPair(algorithm, {
    extractable: true,
    ...(algorithm === "RS256" ? { modulusLength: 2048 } : {}),
  });
  return { ...(await exportJWK(privateKey)), alg: algorithm };
}
