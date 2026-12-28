-- Bếp Nhà v1.1: replace the three known v1.0 seed IDs that are incompatible
-- with RFC UUID validation in Express. Never delete user-created content or
-- change meal snapshots/history. Safe to run again; fresh seeds already use
-- the corrected identifiers.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$
DECLARE pair record; old_recipe recipes%ROWTYPE;
BEGIN
 FOR pair IN SELECT * FROM (VALUES
  ('40000000-0000-0000-0000-000000000001'::uuid,'40000000-0000-4000-8000-000000000001'::uuid,'Cơm gà rau củ'),
  ('40000000-0000-0000-0000-000000000002'::uuid,'40000000-0000-4000-8000-000000000002'::uuid,'Canh rau củ'),
  ('40000000-0000-0000-0000-000000000003'::uuid,'40000000-0000-4000-8000-000000000003'::uuid,'Trứng sốt cà chua')
 ) AS v(old_id,new_id,seed_name)
 LOOP
  SELECT * INTO old_recipe FROM recipes WHERE id=pair.old_id FOR UPDATE;
  IF NOT FOUND THEN CONTINUE; END IF;
  IF old_recipe.source<>'seed' OR old_recipe.visibility<>'public' OR
     old_recipe.space_id IS NOT NULL OR old_recipe.created_by IS NOT NULL OR old_recipe.name<>pair.seed_name THEN
    RAISE EXCEPTION 'Unexpected legacy recipe: migration stopped without changing data';
  END IF;
  IF EXISTS(SELECT 1 FROM recipes WHERE id=pair.new_id AND
       (source<>'seed' OR visibility<>'public' OR space_id IS NOT NULL OR created_by IS NOT NULL OR name<>pair.seed_name)) THEN
    RAISE EXCEPTION 'Replacement recipe identifier is occupied: migration stopped';
  END IF;
  IF old_recipe.validation_status='validated' AND NOT EXISTS(SELECT 1 FROM recipes WHERE id=pair.new_id)
  THEN
    INSERT INTO recipes(id,name,visibility,source,validation_status,base_servings,cook_minutes,source_url,image_object_key)
      VALUES(pair.new_id,old_recipe.name,'public','seed','draft',old_recipe.base_servings,old_recipe.cook_minutes,old_recipe.source_url,old_recipe.image_object_key);
    INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base,optional,note)
      SELECT pair.new_id,food_id,quantity_base,optional,note FROM recipe_ingredients WHERE recipe_id=pair.old_id;
    INSERT INTO recipe_steps(recipe_id,step_no,instruction,minutes)
      SELECT pair.new_id,step_no,instruction,minutes FROM recipe_steps WHERE recipe_id=pair.old_id;
    UPDATE recipes SET validation_status='validated' WHERE id=pair.new_id;
  END IF;
  -- Keep original rows if any historical reference exists. Their snapshots
  -- remain readable, but these old IDs no longer appear in recipe listings.
  UPDATE recipes SET validation_status='rejected',updated_at=clock_timestamp()
    WHERE id=pair.old_id AND validation_status<>'rejected';
  DELETE FROM recipes WHERE id=pair.old_id
    AND NOT EXISTS(SELECT 1 FROM meal_entries WHERE recipe_id=pair.old_id)
    AND NOT EXISTS(SELECT 1 FROM chat_shares WHERE recipe_id=pair.old_id);
 END LOOP;
 -- Prevent another placeholder SQL ID from appearing as an API-visible,
 -- validated recipe. Legacy rejected references are allowed for history.
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='bep_nha.recipes'::regclass AND conname='recipes_validated_uuid_v11') THEN
  ALTER TABLE recipes ADD CONSTRAINT recipes_validated_uuid_v11 CHECK
   (validation_status<>'validated' OR id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
 END IF;
END $$;
COMMIT;
