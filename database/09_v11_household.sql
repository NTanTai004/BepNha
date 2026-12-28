-- Bếp Nhà v1.1: explicitly convert an owner's personal space to a shared household.
-- Existing IDs, stock, ledger, meal/shopping plans, and ownership are retained.
-- Does not merge invitees' personal spaces; AI and preferences remain user-scoped.
-- Apply after 03_supabase.sql on both existing Cloud and fresh test databases.
BEGIN;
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
COMMIT;
