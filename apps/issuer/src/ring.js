import { generateKeyPair, exportJWK, base64url } from "jose";
import { publicKey } from "./keys.js";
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
  return (await q.run()).meta.changes === 1;
}
async function generate() {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  return exportJWK(privateKey);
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
  await store(e, { active: await generate() }, 0, true);
  return load(e);
}
export async function signingKeys(e) {
  if (e.KEY_MODE === "managed") {
    const state = await loadManaged(e);
    if (!state) throw Error("Managed ring unavailable");
    return { key: state.active, extra: state.next || state.previous };
  }
  if (e.KEY_MODE && e.KEY_MODE !== "prepare") throw Error("Unknown mode");
  return {
    key: JSON.parse(e.SIGNING_KEY),
    extra: e.EXTRA_PUBLIC_KEY ? JSON.parse(e.EXTRA_PUBLIC_KEY) : null,
  };
}
export async function command(e, op = "status", revision) {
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
    const active = e.SIGNING_KEY ? JSON.parse(e.SIGNING_KEY) : await generate();
    if (!active.d) throw Error();
    await publicKey(active);
    state = { active };
  } else if (op === "stage") {
    state = {
      active: ring.active,
      next: await generate(),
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
