CREATE TABLE signing_ring (
 issuer TEXT PRIMARY KEY,
 revision INTEGER NOT NULL,
 sealed TEXT NOT NULL
);
