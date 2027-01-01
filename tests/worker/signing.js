// Local-only Workers runtime fixture. It uses an in-memory custom provider
// and synthetic origins: no actual provider or deployment is contacted.
import { generateSigningKey, publicKey } from "../../apps/issuer/src/keys.js";
import { SIGNING_ALGORITHMS } from "../../packages/server/algorithms.js";
import worker from "../../apps/issuer/src/worker.js";
import { verifier } from "../../packages/server/verify.js";
import { createLocalJWKSet, decodeProtectedHeader } from "jose";
import { allowLimits } from "../helpers/limit-fixture.js";

export default {
  async fetch() {
    const issuer = "https://issuer.example";
    const origin = "https://viewer.example";
    const results = [];
    for (const algorithm of SIGNING_ALGORITHMS) {
      const key = await generateSigningKey(algorithm);
      const env = {
        ISSUER: issuer,
        ORIGINS: origin,
        APP_ID: "viewer",
        PROVIDER: "custom",
        CUSTOM_PROVIDER: {
          async fetch(_, options) {
            const proof = JSON.parse(options.body);
            return Response.json({
              success: true,
              appId: proof.appId,
              origin: proof.origin,
            });
          },
        },
        SIGNING_KEY: JSON.stringify(key),
        ...allowLimits(),
      };
      const request = new Request(issuer + "/exchange", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: "viewer",
          provider: "custom",
          response: "fixture",
        }),
      });
      const issued = await worker.fetch(request, env);
      if (!issued.ok)
        throw Error(algorithm + " issuance failed: " + issued.status);
      const { token } = await issued.json();
      const jwks = await (
        await worker.fetch(new Request(issuer + "/.well-known/jwks.json"), env)
      ).json();
      const verify = verifier(issuer, "viewer", createLocalJWKSet(jwks), {
        provider: "custom",
        algorithms: [algorithm],
      });
      const claims = await verify(token);
      if (
        claims.origin !== origin ||
        decodeProtectedHeader(token).alg !== algorithm
      )
        throw Error("Incorrect claims");
      const protectedResponse = await worker.fetch(
        new Request(issuer + "/protected", {
          headers: { Origin: origin, "X-App-Check": token },
        }),
        env,
      );
      if (!protectedResponse.ok)
        throw Error("Protected request failed: " + protectedResponse.status);
      if (JSON.stringify(jwks.keys[0]) !== JSON.stringify(await publicKey(key)))
        throw Error("Incorrect public key");
      results.push({
        algorithm,
        tokenBytes: token.length,
        keyType: jwks.keys[0].kty,
      });
    }
    return Response.json(results);
  },
};
