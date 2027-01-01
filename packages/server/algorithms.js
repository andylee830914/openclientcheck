// Only these signing algorithms are supported. Never derive an allowlist from
// an untrusted token header.
export const SIGNING_ALGORITHMS = Object.freeze([
  "RS256",
  "ML-DSA-44",
  "ML-DSA-65",
  "ML-DSA-87",
]);
export const DEFAULT_SIGNING_ALGORITHM = "RS256";
export function verificationAlgorithms(value = SIGNING_ALGORITHMS) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    !value.every((algorithm) => SIGNING_ALGORITHMS.includes(algorithm))
  ) {
    throw Error("Unsupported signing algorithm policy");
  }
  return [...new Set(value)];
}
