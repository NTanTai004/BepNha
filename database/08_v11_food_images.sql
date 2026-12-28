-- Bếp Nhà v1.1: private bounded thumbnails on scoped custom foods.
-- Avoid a public bucket or storage credentials. No existing data is modified.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS image_mime_type text;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS image_bytes bytea;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='food_private_thumbnail' AND conrelid='bep_nha.foods'::regclass) THEN
    ALTER TABLE foods ADD CONSTRAINT food_private_thumbnail CHECK (
      (image_mime_type IS NULL AND image_bytes IS NULL) OR
      (space_id IS NOT NULL AND image_mime_type IS NOT NULL AND image_mime_type='image/png'
       AND image_bytes IS NOT NULL AND octet_length(image_bytes) BETWEEN 45 AND 262144)
    );
  END IF;
END $$;
-- Existing RLS stays in place. No extra privileges are granted to browser, worker,
-- public, or other accounts. Express checks active scope membership before use.
COMMIT;
