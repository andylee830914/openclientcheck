-- Legacy profiles remain readable without rewriting app rows/debug grants.
ALTER TABLE apps ADD COLUMN rate_profile TEXT
 CHECK(rate_profile IN ('low','standard','high','very_high','maximum'));

-- New deployments enroll the first app with the new defaults.
-- Existing installed applications retain their configured TTL and policy.
DROP TRIGGER openclientcheck_install_seed;
CREATE TRIGGER openclientcheck_install_seed AFTER INSERT ON openclientcheck_installation
BEGIN
  INSERT INTO apps(id,origins,enabled,debug,provider,ttl,refresh,mode,rpm,metric_key,rate_profile)
  VALUES(NEW.app_id,NEW.origins,1,0,'turnstile',1800,0,'enforce',30,lower(hex(randomblob(12))),'standard');
END;
