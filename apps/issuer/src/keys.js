import { calculateJwkThumbprint } from "jose";
export async function publicKey({ kty, crv, x, y }) {
  if (kty !== "EC" || crv !== "P-256" || !x || !y) throw Error("Invalid key");
  return {
    kty,
    crv,
    x,
    y,
    kid: await calculateJwkThumbprint({ kty, crv, x, y }),
    use: "sig",
    alg: "ES256",
  };
}
