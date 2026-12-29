-- Bếp Nhà v1.5 — one owned active space and flexible bounded meal-plan dates.
-- Logical deletion retains historical rows/foreign keys; no automatic cleanup of legacy duplicates.
-- Apply after 11_v12_dietary_groups.sql; safe to re-run.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$ BEGIN
  IF bep_nha.schema_version_v12()<>12 THEN RAISE EXCEPTION 'Apply 11_v12_dietary_groups.sql first'; END IF;
END $$;
LOCK TABLE bep_nha.spaces IN SHARE ROW EXCLUSIVE MODE;

-- Archived personal spaces must not occupy the one-active-personal slot.
DROP INDEX IF EXISTS bep_nha.uq_personal_space_owner;
CREATE UNIQUE INDEX uq_personal_space_owner ON bep_nha.spaces(owner_id)
  WHERE kind='personal' AND archived_at IS NULL;

-- Protect creation at the table boundary, not only the API. The owner row is
-- changed (even though the visible value is unchanged), serializing creation
-- and enforcing recheck/serialization failure under concurrent transactions,
-- including when a legacy account still has several active spaces.
CREATE OR REPLACE FUNCTION bep_nha.guard_owned_space_v15()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.owner_id<>OLD.owner_id THEN
      RAISE EXCEPTION 'SPACE_OWNER_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
      RAISE EXCEPTION 'ARCHIVED_SPACE_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.archived_at IS NULL THEN
    UPDATE app_users SET display_name=display_name
      WHERE id=NEW.owner_id AND disabled_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM spaces WHERE owner_id=NEW.owner_id AND archived_at IS NULL) THEN
      RAISE EXCEPTION 'OWNED_SPACE_ALREADY_EXISTS' USING ERRCODE='23505';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_owned_space_v15 ON bep_nha.spaces;
CREATE TRIGGER trg_owned_space_v15 BEFORE INSERT OR UPDATE OF owner_id,archived_at
  ON bep_nha.spaces FOR EACH ROW EXECUTE FUNCTION bep_nha.guard_owned_space_v15();

-- When old accounts have no duplicates, also install the hard unique index.
-- If legacy duplicates exist, the trigger still prevents any new active space;
-- retain all existing rows until the owner chooses which ones to remove.
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM spaces WHERE archived_at IS NULL
    GROUP BY owner_id HAVING count(*)>1) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_active_space_owner_v15
      ON bep_nha.spaces(owner_id) WHERE archived_at IS NULL;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.create_space(p_actor uuid,p_kind text,p_name text,p_timezone text DEFAULT 'Asia/Ho_Chi_Minh')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    -- Shared lock order with convert/archive: current actor first, then space.
    PERFORM 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM spaces WHERE owner_id=p_actor AND archived_at IS NULL) THEN
      RAISE EXCEPTION 'OWNED_SPACE_ALREADY_EXISTS' USING ERRCODE='23505';
    END IF;
    INSERT INTO spaces(owner_id,kind,name,timezone) VALUES(p_actor,p_kind,trim(p_name),p_timezone) RETURNING id INTO v_id;
    INSERT INTO space_members(space_id,user_id,role,joined_at) VALUES(v_id,p_actor,'owner',clock_timestamp());
    INSERT INTO storage_locations(space_id,name,storage_type) VALUES
      (v_id,'Tủ thực phẩm','pantry'),(v_id,'Ngăn mát','refrigerated'),(v_id,'Ngăn đông','frozen');
    RETURN v_id;
END $$;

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
    -- Don't silently resurrect a deleted pantry. Existing profiles which have
    -- only archived spaces can explicitly create a replacement from the UI.
    IF NOT EXISTS(SELECT 1 FROM spaces WHERE owner_id=v_user) THEN
      PERFORM create_space(v_user,'personal','Bếp cá nhân');
    END IF;
    RETURN v_user;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.archive_space(p_actor uuid,p_space uuid,p_confirm boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_archived_at timestamptz;
BEGIN
    IF p_confirm IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'SPACE_DELETE_CONFIRM_REQUIRED' USING ERRCODE='22023';
    END IF;
    PERFORM 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    SELECT archived_at INTO v_archived_at FROM spaces
      WHERE id=p_space AND owner_id=p_actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
    -- A network retry for the same already archived ID must not archive a
    -- replacement pantry, create a duplicate audit event, or recreate data.
    IF v_archived_at IS NOT NULL THEN RETURN p_space; END IF;
    PERFORM require_owner(p_space,p_actor);
    -- Preserve the owner member row required by deferred historical constraints.
    -- Revoke other memberships and invitation codes. Runtime access also
    -- requires archived_at IS NULL (including owner).
    PERFORM 1 FROM space_members WHERE space_id=p_space AND status='active'
      ORDER BY user_id FOR UPDATE;
    UPDATE spaces SET archived_at=clock_timestamp() WHERE id=p_space;
    UPDATE space_members SET status='revoked' WHERE space_id=p_space
      AND status='active' AND role<>'owner';
    UPDATE space_invitations SET status='revoked' WHERE space_id=p_space AND status='pending';
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id)
      VALUES(p_actor,p_space,'space_archived','space',p_space);
    RETURN p_space;
END $$;

-- Extend the already-existing meal plan date columns; no rows are rewritten.
-- Keep legacy day/week semantics exactly, allow exact 2–6 day custom plans.
ALTER TABLE bep_nha.meal_plans
  DROP CONSTRAINT IF EXISTS meal_plans_period_type_check,
  DROP CONSTRAINT IF EXISTS meal_plans_check;
ALTER TABLE bep_nha.meal_plans
  ADD CONSTRAINT meal_plans_period_type_check CHECK (period_type IN ('day','week','custom')),
  ADD CONSTRAINT meal_plans_check CHECK (
    (period_type='day' AND end_on=start_on) OR
    (period_type='week' AND end_on=start_on+6) OR
    (period_type='custom' AND end_on BETWEEN start_on+1 AND start_on+5));

CREATE OR REPLACE FUNCTION bep_nha.schema_version_v15() RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT 15 $$;
REVOKE ALL ON FUNCTION bep_nha.archive_space(uuid,uuid,boolean),
  bep_nha.guard_owned_space_v15(),bep_nha.schema_version_v15() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bep_nha.archive_space(uuid,uuid,boolean),
  bep_nha.schema_version_v15() TO bep_nha_backend;
COMMIT;
