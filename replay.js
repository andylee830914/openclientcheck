// All consumers of an issuer must share this D1 database.
export async function consume(db, claims) {
  if (!db || !claims.jti || claims.exp <= Math.floor(Date.now() / 1000))
    throw Error("Cannot consume");
  const r = await db
    .prepare(
      "INSERT INTO spent_tokens(jti,expires) VALUES(?,?) ON CONFLICT(jti) DO NOTHING",
    )
    .bind(claims.jti, claims.exp)
    .run();
  if (r.meta.changes !== 1)
    throw Object.assign(Error("Already consumed"), { code: "REPLAY" });
}
export async function cleanup(env) {
  if (!env.DB) return;
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM spent_tokens WHERE expires<=?").bind(
      Math.floor(now / 1000) - 300,
    ),
    env.DB.prepare("DELETE FROM debug_tokens WHERE expires<=?").bind(now),
  ]);
}
