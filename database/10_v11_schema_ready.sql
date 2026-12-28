-- Bếp Nhà 1.1 migration completion marker. Apply only after 07, 08, 09.
-- The function is deliberately read-only and exposes no household/user data.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$
BEGIN
  IF to_regprocedure('bep_nha.convert_personal_to_household(uuid,uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Apply 09_v11_household.sql first';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema='bep_nha' AND table_name='foods'
      AND column_name IN ('image_mime_type','image_bytes')) <> 2 THEN
    RAISE EXCEPTION 'Apply 08_v11_food_images.sql first';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='bep_nha.recipes'::regclass AND conname='recipes_validated_uuid_v11') THEN
    RAISE EXCEPTION 'Apply 07_v11_recipes.sql first';
  END IF;
  IF EXISTS (SELECT 1 FROM recipes WHERE id IN
     ('40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003')
     AND validation_status='validated') THEN
    RAISE EXCEPTION 'Apply 07_v11_recipes.sql first';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION bep_nha.schema_version_v11() RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog
AS $$ SELECT 11 $$;
REVOKE ALL ON FUNCTION bep_nha.schema_version_v11() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bep_nha.schema_version_v11() TO bep_nha_backend;
COMMIT;
