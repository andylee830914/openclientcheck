CREATE TABLE apps (
 id TEXT PRIMARY KEY, origins TEXT NOT NULL, enabled INTEGER NOT NULL,
 debug INTEGER NOT NULL, provider TEXT NOT NULL DEFAULT 'turnstile',
 revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE debug_tokens(
 id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id),
 digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
);
CREATE INDEX debug_app ON debug_tokens(app,expires);
CREATE TRIGGER clear_debug AFTER UPDATE ON apps
BEGIN DELETE FROM debug_tokens WHERE app=NEW.id; END;
