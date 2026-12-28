-- Additive migration for preference groups. Safe to run again. Existing values
-- and all household/stock/chat data are preserved; empty means no broad rules.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$ BEGIN
 IF bep_nha.schema_version_v11()<>11 THEN RAISE EXCEPTION 'Apply 07-10 first'; END IF;
END $$;
ALTER TABLE bep_nha.user_preferences ADD COLUMN IF NOT EXISTS dietary_groups text[] NOT NULL DEFAULT '{}';
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='bep_nha.user_preferences'::regclass AND conname='user_preferences_dietary_groups_v12') THEN
  ALTER TABLE bep_nha.user_preferences ADD CONSTRAINT user_preferences_dietary_groups_v12 CHECK (
      dietary_groups <@ ARRAY['fish','seafood','spicy']::text[] AND array_position(dietary_groups,NULL) IS NULL AND cardinality(dietary_groups)<=3);
 END IF;
END $$;
CREATE OR REPLACE FUNCTION bep_nha.schema_version_v12() RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT 12 $$;
REVOKE ALL ON FUNCTION bep_nha.schema_version_v12() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bep_nha.schema_version_v12() TO bep_nha_backend;
COMMIT;
