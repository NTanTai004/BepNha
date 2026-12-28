-- Bếp Nhà v1.1 | transaction-safe upgrade from existing v1.0/v1.0.1.
-- Do not run 01-06 again. This script contains no credentials.
-- Run in SQL Editor of the intended Bep Nha Supabase project as database owner.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '90s';
SET LOCAL search_path TO pg_catalog,bep_nha;
CREATE TEMP TABLE bepnha_v11_preserve(name text PRIMARY KEY, fingerprint text NOT NULL) ON COMMIT DROP;
DO $guard$
DECLARE t text;
BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='bep_nha' AND c.relkind='r' AND c.relrowsecurity)<>46 THEN
    RAISE EXCEPTION 'Unexpected schema/RLS; stop upgrade';
 END IF;
 FOREACH t IN ARRAY ARRAY['app_users','user_preferences','spaces','space_members','space_invitations','user_widget_settings','user_food_preferences','storage_locations','stock_operations','intake_batches','intake_lines','inventory_lots','inventory_movements','ai_conversations','ai_messages','meal_plans','meal_entries','meal_entry_ingredients','meal_diners','cooking_confirmations','cooking_lines','shopping_lists','shopping_items','shopping_item_meals','chat_rooms','chat_members','chat_messages','chat_attachments','chat_reactions','chat_pins','chat_shares','notification_preferences','notifications','push_subscriptions','push_deliveries','audit_logs'] LOOP
   EXECUTE format('INSERT INTO pg_temp.bepnha_v11_preserve SELECT %L, md5(COALESCE(string_agg(to_jsonb(x)::text, E''\n'' ORDER BY to_jsonb(x)::text),'''')) FROM bep_nha.%I x',t,t);
 END LOOP;
END $guard$;
INSERT INTO pg_temp.bepnha_v11_preserve(name,fingerprint) SELECT 'user_catalog', (SELECT md5(COALESCE(string_agg(v, E'\n' ORDER BY v),'')) FROM (
 SELECT 'food:' || (to_jsonb(f)-'image_bytes'-'image_mime_type')::text AS v FROM bep_nha.foods f WHERE f.space_id IS NOT NULL
 UNION ALL SELECT 'recipe:' || to_jsonb(r)::text FROM bep_nha.recipes r WHERE r.source<>'seed' OR r.space_id IS NOT NULL
 UNION ALL SELECT 'ingredient:' || to_jsonb(i)::text FROM bep_nha.recipe_ingredients i JOIN bep_nha.recipes r ON r.id=i.recipe_id WHERE r.source<>'seed' OR r.space_id IS NOT NULL
 UNION ALL SELECT 'step:' || to_jsonb(i)::text FROM bep_nha.recipe_steps i JOIN bep_nha.recipes r ON r.id=i.recipe_id WHERE r.source<>'seed' OR r.space_id IS NOT NULL
) protected_catalog);

-- Bếp Nhà v1.1: replace the three known v1.0 seed IDs that are incompatible
-- with RFC UUID validation in Express. Never delete user-created content or
-- change meal snapshots/history. Safe to run again; fresh seeds already use
-- the corrected identifiers.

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

-- Bếp Nhà v1.1: private bounded thumbnails on scoped custom foods.
-- Avoid a public bucket or storage credentials. No existing data is modified.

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

-- Bếp Nhà v1.1: explicitly convert an owner's personal space to a shared household.
-- Existing IDs, stock, ledger, meal/shopping plans, and ownership are retained.
-- Does not merge invitees' personal spaces; AI and preferences remain user-scoped.
-- Apply after 03_supabase.sql on both existing Cloud and fresh test databases.

SET LOCAL search_path TO pg_catalog,bep_nha;

-- Previous schema forbade changing kind; allow only an irreversible conversion
-- without changing owner. Runtime roles still cannot UPDATE kind directly
-- (no column grant); the SECURITY DEFINER entrypoint below checks owner and locks.
CREATE OR REPLACE FUNCTION bep_nha.guard_space_kind()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.kind<>OLD.kind AND NOT (
        OLD.kind='personal' AND NEW.kind='household' AND NEW.owner_id=OLD.owner_id
    ) THEN RAISE EXCEPTION 'SPACE_KIND_IMMUTABLE' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END $$;

-- A converted space must receive a chat room and linked active owner atomically.
-- This also protects a trusted future migration updating kind directly.
CREATE OR REPLACE FUNCTION bep_nha.create_room_for_household()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.kind='household' THEN
        INSERT INTO chat_rooms(space_id) VALUES(NEW.id) ON CONFLICT(space_id) DO NOTHING;
        IF TG_OP='UPDATE' THEN
            INSERT INTO chat_members(room_id,space_id,user_id)
                SELECT r.id,m.space_id,m.user_id
                FROM chat_rooms r JOIN space_members m ON m.space_id=r.space_id
                WHERE r.space_id=NEW.id AND m.status='active'
                ON CONFLICT(room_id,user_id) DO NOTHING;
        END IF;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_household_room ON bep_nha.spaces;
CREATE TRIGGER trg_household_room AFTER INSERT OR UPDATE OF kind ON bep_nha.spaces
    FOR EACH ROW EXECUTE FUNCTION bep_nha.create_room_for_household();

CREATE OR REPLACE FUNCTION bep_nha.convert_personal_to_household(
    p_actor uuid, p_space uuid, p_name text, p_timezone text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space spaces%ROWTYPE;
BEGIN
    -- Keep lock order consistent with personal-space bootstrap: user then space.
    PERFORM 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    PERFORM lock_space(p_space,p_actor,true);
    PERFORM require_owner(p_space,p_actor);
    SELECT * INTO v_space FROM spaces WHERE id=p_space AND owner_id=p_actor;
    IF NOT FOUND THEN RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
    IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'INVALID_HOUSEHOLD_NAME' USING ERRCODE='22023';
    END IF;
    IF v_space.kind='household' THEN
        -- Retry of the successful request is harmless, but not a rename operation.
        IF v_space.name=trim(p_name) AND
           (p_timezone IS NULL OR v_space.timezone=p_timezone) THEN RETURN p_space; END IF;
        RAISE EXCEPTION 'ALREADY_HOUSEHOLD_SPACE' USING ERRCODE='23505';
    END IF;
    UPDATE spaces SET kind='household',name=trim(p_name),timezone=COALESCE(p_timezone,timezone)
      WHERE id=p_space;
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id)
        VALUES(p_actor,p_space,'space_converted_to_household','space',p_space);
    RETURN p_space;
END $$;

-- Bootstrap must not regenerate a personal pantry after an explicit conversion.
-- Existing separate household memberships, or legacy owners with multiple spaces,
-- stay intact; new owners are provisioned only when they own no active space.
CREATE OR REPLACE FUNCTION bep_nha.ensure_profile(p_verified_auth_user_id uuid,p_display_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_user uuid;
BEGIN
    IF p_verified_auth_user_id IS NULL THEN RAISE EXCEPTION 'VERIFIED_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
    INSERT INTO app_users(auth_user_id,display_name) VALUES(p_verified_auth_user_id,p_display_name)
      ON CONFLICT(auth_user_id) DO NOTHING;
    SELECT id INTO v_user FROM app_users WHERE auth_user_id=p_verified_auth_user_id AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    INSERT INTO user_preferences(user_id) VALUES(v_user) ON CONFLICT DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM spaces WHERE owner_id=v_user AND archived_at IS NULL) THEN
        PERFORM create_space(v_user,'personal','Bếp cá nhân');
    END IF;
    RETURN v_user;
END $$;

REVOKE ALL ON FUNCTION bep_nha.convert_personal_to_household(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bep_nha.convert_personal_to_household(uuid,uuid,text,text) TO bep_nha_backend;
-- No user-facing global-admin operations remain. Preserve the old function
-- definition and role column for historical data / original migration fixtures,
-- but revoke runtime permission and public catalog writes. Reads stay available.
REVOKE EXECUTE ON FUNCTION bep_nha.require_global_admin(uuid) FROM bep_nha_backend;
REVOKE INSERT,UPDATE ON bep_nha.categories,bep_nha.units,bep_nha.food_aliases,
  bep_nha.barcode_products,bep_nha.storage_guidelines FROM bep_nha_backend;
-- Custom foods are still supported; public seed foods are DB-owner-maintained.
DROP POLICY IF EXISTS internal_backend ON bep_nha.foods;
DROP POLICY IF EXISTS backend_foods_read ON bep_nha.foods;
DROP POLICY IF EXISTS backend_foods_insert_scoped ON bep_nha.foods;
DROP POLICY IF EXISTS backend_foods_update_scoped ON bep_nha.foods;
CREATE POLICY backend_foods_read ON bep_nha.foods FOR SELECT TO bep_nha_backend USING (true);
CREATE POLICY backend_foods_insert_scoped ON bep_nha.foods FOR INSERT TO bep_nha_backend WITH CHECK(space_id IS NOT NULL);
CREATE POLICY backend_foods_update_scoped ON bep_nha.foods FOR UPDATE TO bep_nha_backend USING(space_id IS NOT NULL) WITH CHECK(space_id IS NOT NULL);
-- Public recipe examples are maintenance-only; ordinary APIs may create, change
-- or archive scoped recipes, never publish or mutate public records.
DROP POLICY IF EXISTS internal_backend ON bep_nha.recipes;
DROP POLICY IF EXISTS backend_recipes_read ON bep_nha.recipes;
DROP POLICY IF EXISTS backend_recipes_write ON bep_nha.recipes;
CREATE POLICY backend_recipes_read ON bep_nha.recipes FOR SELECT TO bep_nha_backend USING (true);
CREATE POLICY backend_recipes_write ON bep_nha.recipes FOR ALL TO bep_nha_backend
    USING(space_id IS NOT NULL AND visibility<>'public')
    WITH CHECK(space_id IS NOT NULL AND visibility<>'public');
DROP POLICY IF EXISTS internal_backend ON bep_nha.recipe_ingredients;
DROP POLICY IF EXISTS backend_ingredients_read ON bep_nha.recipe_ingredients;
DROP POLICY IF EXISTS backend_ingredients_write ON bep_nha.recipe_ingredients;
CREATE POLICY backend_ingredients_read ON bep_nha.recipe_ingredients FOR SELECT TO bep_nha_backend USING (true);
CREATE POLICY backend_ingredients_write ON bep_nha.recipe_ingredients FOR ALL TO bep_nha_backend
    USING(EXISTS(SELECT 1 FROM bep_nha.recipes r WHERE r.id=recipe_id AND r.space_id IS NOT NULL AND r.visibility<>'public'))
    WITH CHECK(EXISTS(SELECT 1 FROM bep_nha.recipes r WHERE r.id=recipe_id AND r.space_id IS NOT NULL AND r.visibility<>'public'));
DROP POLICY IF EXISTS internal_backend ON bep_nha.recipe_steps;
DROP POLICY IF EXISTS backend_steps_read ON bep_nha.recipe_steps;
DROP POLICY IF EXISTS backend_steps_write ON bep_nha.recipe_steps;
CREATE POLICY backend_steps_read ON bep_nha.recipe_steps FOR SELECT TO bep_nha_backend USING (true);
CREATE POLICY backend_steps_write ON bep_nha.recipe_steps FOR ALL TO bep_nha_backend
    USING(EXISTS(SELECT 1 FROM bep_nha.recipes r WHERE r.id=recipe_id AND r.space_id IS NOT NULL AND r.visibility<>'public'))
    WITH CHECK(EXISTS(SELECT 1 FROM bep_nha.recipes r WHERE r.id=recipe_id AND r.space_id IS NOT NULL AND r.visibility<>'public'));

-- Bếp Nhà 1.1 migration completion marker. Apply only after 07, 08, 09.
-- The function is deliberately read-only and exposes no household/user data.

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

SET LOCAL search_path TO pg_catalog,bep_nha;
DO $guard$
DECLARE t text; after_fingerprint text; before_fingerprint text;
BEGIN
 FOREACH t IN ARRAY ARRAY['app_users','user_preferences','spaces','space_members','space_invitations','user_widget_settings','user_food_preferences','storage_locations','stock_operations','intake_batches','intake_lines','inventory_lots','inventory_movements','ai_conversations','ai_messages','meal_plans','meal_entries','meal_entry_ingredients','meal_diners','cooking_confirmations','cooking_lines','shopping_lists','shopping_items','shopping_item_meals','chat_rooms','chat_members','chat_messages','chat_attachments','chat_reactions','chat_pins','chat_shares','notification_preferences','notifications','push_subscriptions','push_deliveries','audit_logs'] LOOP
   EXECUTE format('SELECT md5(COALESCE(string_agg(to_jsonb(x)::text,E''\n'' ORDER BY to_jsonb(x)::text),'''')) FROM bep_nha.%I x',t) INTO after_fingerprint;
   SELECT fingerprint INTO before_fingerprint FROM pg_temp.bepnha_v11_preserve WHERE name=t;
   IF before_fingerprint IS DISTINCT FROM after_fingerprint THEN
      RAISE EXCEPTION 'Existing data unexpectedly changed in %; rollback upgrade',t;
   END IF;
 END LOOP;
 IF (SELECT fingerprint FROM pg_temp.bepnha_v11_preserve WHERE name='user_catalog') IS DISTINCT FROM (SELECT md5(COALESCE(string_agg(v, E'\n' ORDER BY v),'')) FROM (
 SELECT 'food:' || (to_jsonb(f)-'image_bytes'-'image_mime_type')::text AS v FROM bep_nha.foods f WHERE f.space_id IS NOT NULL
 UNION ALL SELECT 'recipe:' || to_jsonb(r)::text FROM bep_nha.recipes r WHERE r.source<>'seed' OR r.space_id IS NOT NULL
 UNION ALL SELECT 'ingredient:' || to_jsonb(i)::text FROM bep_nha.recipe_ingredients i JOIN bep_nha.recipes r ON r.id=i.recipe_id WHERE r.source<>'seed' OR r.space_id IS NOT NULL
 UNION ALL SELECT 'step:' || to_jsonb(i)::text FROM bep_nha.recipe_steps i JOIN bep_nha.recipes r ON r.id=i.recipe_id WHERE r.source<>'seed' OR r.space_id IS NOT NULL
) protected_catalog) THEN
   RAISE EXCEPTION 'Existing custom foods/recipes unexpectedly changed; rollback upgrade';
 END IF;
 IF bep_nha.schema_version_v11()<>11 THEN RAISE EXCEPTION 'Version marker missing'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='bep_nha' AND c.relkind='r' AND c.relrowsecurity)<>46 THEN
    RAISE EXCEPTION 'Unexpected RLS after upgrade'; END IF;
END $guard$;
COMMIT;
SELECT bep_nha.schema_version_v11() AS version,
 (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='bep_nha' AND c.relkind='r' AND c.relrowsecurity) AS rls_tables,
 (SELECT count(*) FROM bep_nha.recipes WHERE source='seed' AND validation_status='validated') AS validated_seed,
 (SELECT count(*) FROM bep_nha.recipes WHERE id IN ('40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003') AND validation_status='validated') AS invalid_seed_active,
 true AS protected_rows_preserved;
