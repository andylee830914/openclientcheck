-- One-time install marker and atomic first-app enrollment.
-- Existing registries are never seeded by the deploy-button installer.
CREATE TABLE edgecheck_installation (
  id INTEGER PRIMARY KEY CHECK(id=1),
  app_id TEXT NOT NULL,
  origins TEXT NOT NULL
);
CREATE TRIGGER edgecheck_install_guard BEFORE INSERT ON edgecheck_installation
WHEN EXISTS (SELECT 1 FROM apps)
BEGIN
  SELECT RAISE(ABORT, 'Use an empty EdgeCheck database for initial installation');
END;
CREATE TRIGGER edgecheck_install_seed AFTER INSERT ON edgecheck_installation
BEGIN
  INSERT INTO apps(id,origins,enabled,debug,provider,ttl,refresh,mode,rpm,metric_key)
  VALUES(NEW.app_id,NEW.origins,1,0,'turnstile',600,0,'enforce',30,lower(hex(randomblob(12))));
END;
