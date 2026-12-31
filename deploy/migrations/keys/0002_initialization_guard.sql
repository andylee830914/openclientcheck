-- A missing ring after initialization is a recovery incident, not a new install.
CREATE TABLE signing_ring_initializations (
 issuer TEXT PRIMARY KEY
);
INSERT INTO signing_ring_initializations(issuer) SELECT issuer FROM signing_ring;
CREATE TRIGGER remember_signing_ring
 AFTER INSERT ON signing_ring
 BEGIN
  INSERT OR IGNORE INTO signing_ring_initializations(issuer) VALUES(NEW.issuer);
 END;
