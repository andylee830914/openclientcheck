ALTER TABLE apps ADD COLUMN ttl INTEGER NOT NULL DEFAULT 600 CHECK(ttl BETWEEN 120 AND 3600);
ALTER TABLE apps ADD COLUMN refresh INTEGER NOT NULL DEFAULT 0 CHECK(refresh IN (0,1));
ALTER TABLE apps ADD COLUMN mode TEXT NOT NULL DEFAULT 'enforce' CHECK(mode IN ('monitor','enforce'));
ALTER TABLE apps ADD COLUMN rpm INTEGER NOT NULL DEFAULT 30 CHECK(rpm IN (10,30,60));
ALTER TABLE apps ADD COLUMN metric_key TEXT;
UPDATE apps SET metric_key=lower(hex(randomblob(12)));
CREATE UNIQUE INDEX apps_metric ON apps(metric_key);
CREATE TABLE spent_tokens(jti TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE INDEX spent_expiry ON spent_tokens(expires);
