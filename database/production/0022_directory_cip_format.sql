-- Preserve optional codes and leading zeros. Do not infer academic programs
-- from incomplete input or rewrite the original import evidence.
CREATE TABLE shamrock_cip_preflight (ok INTEGER NOT NULL CHECK (ok=1));
INSERT INTO shamrock_cip_preflight
SELECT NOT EXISTS(
  SELECT 1 FROM directory_profiles
  WHERE cip_code <> ''
    AND (length(CAST(cip_code AS BLOB)) <> 7 OR cip_code NOT GLOB '[0-9][0-9].[0-9][0-9][0-9][0-9]')
);
DROP TABLE shamrock_cip_preflight;

CREATE TRIGGER directory_cip_format_insert
BEFORE INSERT ON directory_profiles
WHEN NEW.cip_code <> ''
  AND (length(CAST(NEW.cip_code AS BLOB)) <> 7 OR NEW.cip_code NOT GLOB '[0-9][0-9].[0-9][0-9][0-9][0-9]')
BEGIN
  SELECT RAISE(ABORT, 'CIP code must use 00.0000 format or be blank');
END;

CREATE TRIGGER directory_cip_format_update
BEFORE UPDATE OF cip_code ON directory_profiles
WHEN NEW.cip_code <> ''
  AND (length(CAST(NEW.cip_code AS BLOB)) <> 7 OR NEW.cip_code NOT GLOB '[0-9][0-9].[0-9][0-9][0-9][0-9]')
BEGIN
  SELECT RAISE(ABORT, 'CIP code must use 00.0000 format or be blank');
END;
