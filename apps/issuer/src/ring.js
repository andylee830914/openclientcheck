import { base64url } from "jose";
import {
  publicKey,
  signingAlgorithm,
  isPrivateKey,
  generateSigningKey,
} from "./keys.js";
import {
  DEFAULT_SIGNING_ALGORITHM,
  SIGNING_ALGORITHMS,
} from "../../../packages/server/algorithms.js";
const utf8 = new TextEncoder();
async function wrapping(e, rev, iv) {
  if (!/^[a-f0-9]{64}$/i.test(e.KEY_WRAP_SECRET)) throw Error("Missing key");
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(e.KEY_WRAP_SECRET.match(/../g), (s) => parseInt(s, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  return [
    {
      name: "AES-GCM",
      iv,
      additionalData: utf8.encode(
        JSON.stringify(["openclientcheck-v1", e.ISSUER, rev]),
      ),
    },
    key,
  ];
}
async function load(e) {
  const row = await e.KEY_DB.prepare(
    "SELECT revision,sealed FROM signing_ring WHERE issuer=?",
  )
    .bind(e.ISSUER)
    .first();
  if (!row) return null;
  const [iv, ciphertext] = row.sealed
    .split(".")
    .map((v) => base64url.decode(v));
  const bytes = await crypto.subtle.decrypt(
    ...(await wrapping(e, row.revision, iv)),
    ciphertext,
  );
  return {
    ...JSON.parse(new TextDecoder().decode(bytes)),
    revision: row.revision,
  };
}
async function store(e, state, rev, bootstrap = false) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    ...(await wrapping(e, rev + 1, iv)),
    utf8.encode(JSON.stringify(state)),
  );
  const sealed =
    base64url.encode(iv) + "." + base64url.encode(new Uint8Array(bytes));
  const q = rev
    ? e.KEY_DB.prepare(
        "UPDATE signing_ring SET revision=?,sealed=? WHERE issuer=? AND revision=?",
      ).bind(rev + 1, sealed, e.ISSUER, rev)
    : bootstrap
      ? e.KEY_DB.prepare(
          "INSERT OR IGNORE INTO signing_ring (issuer,revision,sealed) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM signing_ring_initializations) AND NOT EXISTS (SELECT 1 FROM signing_ring)",
        ).bind(e.ISSUER, 1, sealed)
      : e.KEY_DB.prepare(
          "INSERT OR IGNORE INTO signing_ring (issuer,revision,sealed) VALUES(?,?,?)",
        ).bind(e.ISSUER, 1, sealed);
  return (await q.run()).meta.changes > 0;
}
// Legacy or unsupported keys must never be signed with or published.
function unsupported(ring) {
  try {
    for (const key of [ring.active, ring.next, ring.previous].filter(Boolean))
      signingAlgorithm(key);
    return !ring.active;
  } catch {
    return true;
  }
}
function initialAlgorithm(env) {
  return env.SIGNING_ALGORITHM ?? DEFAULT_SIGNING_ALGORITHM;
}
// Bootstrap is enabled exclusively by the fresh installer entrypoint. The
// initialization marker survives deletion of a ring and pins the database to
// its first issuer. Concurrent first requests can only commit one key.
async function loadManaged(e) {
  const existing = await load(e);
  if (existing || !e.KEY_BOOTSTRAP) return existing;
  if (e.SIGNING_KEY || e.EXTRA_PUBLIC_KEY)
    throw Error("Existing keys require the documented adoption flow");
  const initialized = await e.KEY_DB.prepare(
    "SELECT issuer FROM signing_ring_initializations LIMIT 1",
  ).first();
  if (initialized) {
    const concurrent = await load(e);
    if (concurrent) return concurrent;
    throw Error("Managed ring unavailable; restore the original ring");
  }
  await store(
    e,
    { active: await generateSigningKey(initialAlgorithm(e)) },
    0,
    true,
  );
  return load(e);
}
export async function signingKeys(e) {
  if (e.KEY_MODE === "managed") {
    const state = await loadManaged(e);
    if (!state || unsupported(state))
      throw Error("Managed signing ring unavailable or unsupported");
    return { key: state.active, extra: state.next || state.previous };
  }
  if (e.KEY_MODE && e.KEY_MODE !== "prepare") throw Error("Unknown mode");
  return {
    key: JSON.parse(e.SIGNING_KEY),
    extra: e.EXTRA_PUBLIC_KEY ? JSON.parse(e.EXTRA_PUBLIC_KEY) : null,
  };
}
export async function command(e, op = "status", revision, algorithm) {
  if (
    !e.KEY_DB ||
    !["prepare", "managed"].includes(e.KEY_MODE) ||
    !e.ISSUER ||
    e.EXTRA_PUBLIC_KEY
  )
    return { available: false };
  const ring = e.KEY_MODE === "managed" ? await loadManaged(e) : await load(e);
  if (e.KEY_MODE === "managed" && !ring)
    throw Error("Managed ring unavailable");
  if (
    algorithm !== undefined &&
    (!["stage", "replace"].includes(op) ||
      !SIGNING_ALGORITHMS.includes(algorithm))
  )
    return { conflict: true };
  // Replacement is explicit, authorized, revision-checked, and only
  // available when an already-decrypted ring uses an unsupported algorithm.
  // No legacy cryptographic verification or private-key fallback is enabled.
  if (ring && unsupported(ring)) {
    if (e.KEY_MODE !== "managed") throw Error("Unsupported signing ring");
    if (op === "status")
      return {
        available: true,
        phase: "incompatible",
        revision: ring.revision,
        nextOp: "replace",
        after: 0,
        active: null,
        secondary: null,
        activeAlgorithm: null,
        secondaryAlgorithm: null,
      };
    if (op !== "replace" || revision !== ring.revision)
      return { conflict: true };
    const active = await generateSigningKey(algorithm ?? initialAlgorithm(e));
    if (!(await store(e, { active }, ring.revision))) return { conflict: true };
    return command(e);
  }
  const phase = !ring
    ? "empty"
    : ring.next
      ? "staged"
      : ring.previous
        ? "overlap"
        : "ready";
  const current = ring?.revision ?? 0;
  const nextOp = !ring
    ? "initialize"
    : e.KEY_MODE === "prepare"
      ? null
      : { ready: "stage", staged: "activate", overlap: "retire" }[phase];
  const other = ring?.next || ring?.previous;
  if (op === "status")
    return {
      available: true,
      phase,
      revision: current,
      nextOp,
      after: ring?.after ?? 0,
      active: ring ? (await publicKey(ring.active)).kid : null,
      secondary: other ? (await publicKey(other)).kid : null,
      activeAlgorithm: ring ? signingAlgorithm(ring.active) : null,
      secondaryAlgorithm: other ? signingAlgorithm(other) : null,
    };
  if (
    op !== nextOp ||
    !nextOp ||
    current !== revision ||
    Date.now() < (ring?.after || 0)
  )
    return { conflict: true };
  let state;
  if (op === "initialize") {
    if (e.KEY_MODE !== "prepare") return { conflict: true };
    const active = e.SIGNING_KEY
      ? JSON.parse(e.SIGNING_KEY)
      : await generateSigningKey(initialAlgorithm(e));
    if (!isPrivateKey(active)) throw Error("Missing private key");
    await publicKey(active);
    state = { active };
  } else if (op === "stage") {
    state = {
      active: ring.active,
      next: await generateSigningKey(
        algorithm ?? signingAlgorithm(ring.active),
      ),
      after: Date.now() + 900000,
    };
  } else if (op === "activate") {
    state = {
      active: ring.next,
      previous: await publicKey(ring.active),
      after: Date.now() + 3900000,
    };
  } else state = { active: ring.active };
  if (!(await store(e, state, current))) return { conflict: true };
  return command(e);
}
