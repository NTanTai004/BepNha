-- Bếp Nhà v0.5 — transaction routines, invariants and service read interfaces.
-- All SECURITY DEFINER entrypoints expect a TRUSTED actor ID mapped from a verified JWT by Express.
-- They are deliberately NOT public Supabase RPCs. 03_supabase.sql grants only a server role.
BEGIN;
SET LOCAL search_path TO bep_nha, pg_catalog;
ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ---------- Authorization, scope and membership ----------
CREATE FUNCTION require_member(p_space uuid,p_actor uuid,p_write boolean DEFAULT false)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    SELECT m.joined_at INTO v_joined
    FROM space_members m JOIN app_users u ON u.id=m.user_id
    JOIN spaces s ON s.id=m.space_id
    WHERE m.space_id=p_space AND m.user_id=p_actor AND m.status='active'
      AND u.disabled_at IS NULL AND s.archived_at IS NULL
      AND (NOT p_write OR m.role IN ('owner','member'))
    FOR SHARE OF m;
    IF NOT FOUND THEN RAISE EXCEPTION 'SPACE_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    RETURN v_joined;
END $$;

CREATE FUNCTION lock_space(p_space uuid,p_actor uuid,p_write boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    -- All stock writes, meal changes, and membership writes lock the space FIRST.
    -- The coarse lock is intentional: small households; simple deadlock avoidance / no oversell.
    PERFORM 1 FROM spaces WHERE id=p_space FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'SPACE_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    PERFORM require_member(p_space,p_actor,p_write);
END $$;

CREATE FUNCTION require_owner(p_space uuid,p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM require_member(p_space,p_actor,true);
    IF NOT EXISTS (SELECT 1 FROM space_members WHERE space_id=p_space AND user_id=p_actor AND role='owner') THEN
        RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE='42501';
    END IF;
END $$;

CREATE FUNCTION local_day(p_space uuid)
RETURNS date LANGUAGE sql STABLE
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
    SELECT (statement_timestamp() AT TIME ZONE s.timezone)::date FROM spaces s WHERE s.id=p_space
$$;

CREATE FUNCTION require_food(p_space uuid,p_food uuid)
RETURNS void LANGUAGE plpgsql STABLE
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM foods f WHERE f.id=p_food AND (f.space_id IS NULL OR f.space_id=p_space) AND f.active) THEN
        RAISE EXCEPTION 'FOOD_SCOPE_OR_INACTIVE' USING ERRCODE='23514';
    END IF;
END $$;

CREATE FUNCTION check_timezone() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=NEW.timezone) THEN
        RAISE EXCEPTION 'INVALID_TIMEZONE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_space_timezone BEFORE INSERT OR UPDATE OF timezone ON spaces FOR EACH ROW EXECUTE FUNCTION check_timezone();
CREATE TRIGGER trg_preference_timezone BEFORE INSERT OR UPDATE OF timezone ON user_preferences FOR EACH ROW EXECUTE FUNCTION check_timezone();

CREATE FUNCTION check_space_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid; v_owner uuid; v_kind text;
BEGIN
    IF TG_TABLE_NAME='spaces' THEN v_space:=NEW.id;
    ELSIF TG_OP='DELETE' THEN v_space:=OLD.space_id;
    ELSE v_space:=NEW.space_id; END IF;
    SELECT owner_id,kind INTO v_owner,v_kind FROM spaces WHERE id=v_space;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF NOT EXISTS(SELECT 1 FROM space_members WHERE space_id=v_space AND user_id=v_owner AND role='owner' AND status='active') THEN
        RAISE EXCEPTION 'SPACE_MUST_HAVE_EXACT_ACTIVE_OWNER' USING ERRCODE='23514';
    END IF;
    IF v_kind='personal' AND EXISTS(SELECT 1 FROM space_members WHERE space_id=v_space AND user_id<>v_owner AND status='active') THEN
        RAISE EXCEPTION 'PERSONAL_SPACE_CANNOT_HAVE_OTHER_ACTIVE_MEMBERS' USING ERRCODE='23514';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_space_owner_check AFTER INSERT OR UPDATE ON spaces
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_space_owner();
CREATE CONSTRAINT TRIGGER trg_members_owner_check AFTER INSERT OR UPDATE OR DELETE ON space_members
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_space_owner();

CREATE FUNCTION membership_interval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.space_id<>OLD.space_id OR NEW.user_id<>OLD.user_id THEN
        RAISE EXCEPTION 'MEMBERSHIP_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.status='revoked' AND NEW.status='active' THEN
        NEW.joined_at:=clock_timestamp(); NEW.revoked_at:=NULL;
    ELSIF OLD.status='active' AND NEW.status='revoked' THEN
        NEW.joined_at:=OLD.joined_at; NEW.revoked_at:=clock_timestamp();
    ELSE
        IF NEW.joined_at IS DISTINCT FROM OLD.joined_at OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
            RAISE EXCEPTION 'MEMBERSHIP_TIMESTAMPS_IMMUTABLE' USING ERRCODE='23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_member_interval BEFORE UPDATE ON space_members FOR EACH ROW EXECUTE FUNCTION membership_interval();

CREATE FUNCTION create_room_for_household() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.kind='household' THEN INSERT INTO chat_rooms(space_id) VALUES(NEW.id); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_household_room AFTER INSERT ON spaces FOR EACH ROW EXECUTE FUNCTION create_room_for_household();

CREATE FUNCTION sync_chat_membership() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.status='active' THEN
        INSERT INTO chat_members(room_id,space_id,user_id)
            SELECT r.id,NEW.space_id,NEW.user_id FROM chat_rooms r WHERE r.space_id=NEW.space_id
            ON CONFLICT(room_id,user_id) DO NOTHING;
    END IF;
    IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
        UPDATE chat_members SET last_read_message_id=NULL WHERE space_id=NEW.space_id AND user_id=NEW.user_id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_sync_chat_membership AFTER INSERT OR UPDATE OF status ON space_members
    FOR EACH ROW EXECUTE FUNCTION sync_chat_membership();

CREATE FUNCTION create_space(p_actor uuid,p_kind text,p_name text,p_timezone text DEFAULT 'Asia/Ho_Chi_Minh')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    PERFORM 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    IF p_kind='personal' THEN
        SELECT id INTO v_id FROM spaces WHERE owner_id=p_actor AND kind='personal';
        IF FOUND THEN RETURN v_id; END IF;
    END IF;
    INSERT INTO spaces(owner_id,kind,name,timezone) VALUES(p_actor,p_kind,p_name,p_timezone) RETURNING id INTO v_id;
    INSERT INTO space_members(space_id,user_id,role,joined_at) VALUES(v_id,p_actor,'owner',clock_timestamp());
    INSERT INTO storage_locations(space_id,name,storage_type) VALUES
      (v_id,'Tủ thực phẩm','pantry'),(v_id,'Ngăn mát','refrigerated'),(v_id,'Ngăn đông','frozen');
    RETURN v_id;
END $$;

CREATE FUNCTION ensure_profile(p_verified_auth_user_id uuid,p_display_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_user uuid;
BEGIN
    IF p_verified_auth_user_id IS NULL THEN RAISE EXCEPTION 'VERIFIED_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
    INSERT INTO app_users(auth_user_id,display_name) VALUES(p_verified_auth_user_id,p_display_name)
      ON CONFLICT(auth_user_id) DO NOTHING;
    SELECT id INTO v_user FROM app_users WHERE auth_user_id=p_verified_auth_user_id AND disabled_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'USER_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    INSERT INTO user_preferences(user_id) VALUES(v_user) ON CONFLICT DO NOTHING;
    PERFORM create_space(v_user,'personal','Bếp cá nhân');
    RETURN v_user;
END $$;

CREATE FUNCTION issue_invitation(p_actor uuid,p_space uuid,p_digest text,p_expires_at timestamptz,
    p_role text,p_invited_user uuid DEFAULT NULL,p_invitee_email text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    PERFORM require_owner(p_space,p_actor);
    IF NOT EXISTS (SELECT 1 FROM spaces WHERE id=p_space AND kind='household') THEN
        RAISE EXCEPTION 'HOUSEHOLD_REQUIRED' USING ERRCODE='23514';
    END IF;
    IF p_expires_at<=clock_timestamp() OR length(p_digest)<32 THEN
        RAISE EXCEPTION 'INVALID_INVITATION' USING ERRCODE='22023';
    END IF;
    INSERT INTO space_invitations(space_id,invited_by,invited_user_id,invitee_email,token_digest,intended_role,expires_at)
        VALUES(p_space,p_actor,p_invited_user,lower(p_invitee_email),p_digest,p_role,p_expires_at) RETURNING id INTO v_id;
    RETURN v_id;
END $$;

CREATE FUNCTION accept_invitation(p_actor uuid,p_digest text,p_verified_email text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE inv space_invitations%ROWTYPE;
BEGIN
    SELECT * INTO inv FROM space_invitations WHERE token_digest=p_digest;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE='42501'; END IF;
    PERFORM 1 FROM spaces WHERE id=inv.space_id AND kind='household' AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE='42501'; END IF;
    SELECT * INTO inv FROM space_invitations WHERE id=inv.id FOR UPDATE;
    IF inv.status<>'pending' OR inv.expires_at<=clock_timestamp() OR
      (inv.invited_user_id IS NOT NULL AND inv.invited_user_id<>p_actor) OR
      (inv.invited_user_id IS NULL AND lower(coalesce(p_verified_email,''))<>inv.invitee_email) OR
      NOT EXISTS (SELECT 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL)
    THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE='42501'; END IF;
    IF EXISTS(SELECT 1 FROM space_members WHERE space_id=inv.space_id AND user_id=p_actor AND status='active') THEN
        RAISE EXCEPTION 'ALREADY_ACTIVE_MEMBER' USING ERRCODE='23505';
    END IF;
    INSERT INTO space_members(space_id,user_id,role,status,joined_at)
        VALUES(inv.space_id,p_actor,inv.intended_role,'active',clock_timestamp())
        ON CONFLICT(space_id,user_id) DO UPDATE SET role=EXCLUDED.role,status='active';
    UPDATE space_invitations SET status='accepted',accepted_at=clock_timestamp() WHERE id=inv.id;
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id)
        VALUES(p_actor,inv.space_id,'membership_join','space_invitation',inv.id);
    RETURN inv.space_id;
END $$;

CREATE FUNCTION revoke_member(p_actor uuid,p_space uuid,p_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true); PERFORM require_owner(p_space,p_actor);
    UPDATE space_members SET status='revoked'
       WHERE space_id=p_space AND user_id=p_user AND status='active' AND role<>'owner';
    IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_REVOCABLE' USING ERRCODE='22023'; END IF;
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id)
        VALUES(p_actor,p_space,'membership_revoke','app_user',p_user);
    -- Backend must also unsubscribe sockets and suppress queued push before delivery.
END $$;

CREATE FUNCTION change_member_role(p_actor uuid,p_space uuid,p_user uuid,p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true); PERFORM require_owner(p_space,p_actor);
    IF p_role IS NULL OR p_role NOT IN ('member','viewer') THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
    UPDATE space_members SET role=p_role WHERE space_id=p_space AND user_id=p_user AND status='active' AND role<>'owner';
    IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_EDITABLE'; END IF;
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id,metadata)
        VALUES(p_actor,p_space,'member_role_change','app_user',p_user,jsonb_build_object('role',p_role));
END $$;

-- ---------- Reference and integrity safeguards ----------
CREATE FUNCTION guard_base_unit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM units WHERE id=NEW.base_unit_id AND factor_to_base=1 AND active) THEN
        RAISE EXCEPTION 'FOOD_BASE_UNIT_MUST_HAVE_FACTOR_ONE' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.base_unit_id<>OLD.base_unit_id OR NEW.space_id IS DISTINCT FROM OLD.space_id) THEN
        RAISE EXCEPTION 'FOOD_SCOPE_AND_BASE_UNIT_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_food_base_unit BEFORE INSERT OR UPDATE OF base_unit_id,space_id ON foods FOR EACH ROW EXECUTE FUNCTION guard_base_unit();

CREATE FUNCTION guard_unit_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.dimension<>OLD.dimension OR NEW.factor_to_base<>OLD.factor_to_base THEN
      RAISE EXCEPTION 'UNIT_CONVERSION_IMMUTABLE_CREATE_NEW_UNIT' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_unit_conversion BEFORE UPDATE ON units FOR EACH ROW EXECUTE FUNCTION guard_unit_conversion();

CREATE FUNCTION guard_scoped_food() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.food_id IS NOT NULL THEN PERFORM require_food(NEW.space_id,NEW.food_id); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_threshold_food_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON stock_thresholds FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();
CREATE TRIGGER trg_intake_food_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON intake_lines FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();
CREATE TRIGGER trg_lot_food_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON inventory_lots FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();
CREATE TRIGGER trg_meal_snapshot_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON meal_entry_ingredients FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();
CREATE TRIGGER trg_cooking_line_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON cooking_lines FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();
CREATE TRIGGER trg_shopping_item_scope BEFORE INSERT OR UPDATE OF food_id,space_id ON shopping_items FOR EACH ROW EXECUTE FUNCTION guard_scoped_food();

CREATE FUNCTION guard_global_food() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM foods WHERE id=NEW.food_id AND space_id IS NULL) THEN
        RAISE EXCEPTION 'GLOBAL_CATALOG_REQUIRES_GLOBAL_FOOD' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_barcode_global_food BEFORE INSERT OR UPDATE OF food_id ON barcode_products FOR EACH ROW EXECUTE FUNCTION guard_global_food();
CREATE TRIGGER trg_guideline_global_food BEFORE INSERT OR UPDATE OF food_id ON storage_guidelines FOR EACH ROW EXECUTE FUNCTION guard_global_food();

CREATE FUNCTION guard_recipe_ingredient() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT space_id INTO v_space FROM recipes WHERE id=NEW.recipe_id;
    PERFORM require_food(v_space,NEW.food_id);
    RETURN NEW;
END $$;
CREATE TRIGGER trg_recipe_ingredient_scope BEFORE INSERT OR UPDATE OF food_id,recipe_id ON recipe_ingredients
    FOR EACH ROW EXECUTE FUNCTION guard_recipe_ingredient();

CREATE FUNCTION validate_reference(p_food uuid,p_space uuid,p_location uuid,p_reference_on date,p_guideline uuid,p_note text)
RETURNS void LANGUAGE plpgsql STABLE
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF p_reference_on IS NULL THEN RETURN; END IF;
    IF p_guideline IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM storage_guidelines g JOIN storage_locations l ON l.id=p_location AND l.space_id=p_space
      WHERE g.id=p_guideline AND g.food_id=p_food AND g.storage_type=l.storage_type AND g.active
    ) THEN RAISE EXCEPTION 'GUIDELINE_DOES_NOT_MATCH_FOOD_STORAGE' USING ERRCODE='23514'; END IF;
    IF p_guideline IS NULL AND nullif(trim(p_note),'') IS NULL THEN
        RAISE EXCEPTION 'REFERENCE_SOURCE_REQUIRED' USING ERRCODE='23514';
    END IF;
END $$;

CREATE FUNCTION immutable_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_HISTORY' USING ERRCODE='23514';
END $$;
CREATE TRIGGER trg_operation_immutable BEFORE UPDATE OR DELETE ON stock_operations FOR EACH ROW EXECUTE FUNCTION immutable_row();
CREATE TRIGGER trg_movement_immutable BEFORE UPDATE OR DELETE ON inventory_movements FOR EACH ROW EXECUTE FUNCTION immutable_row();
CREATE TRIGGER trg_cooking_immutable BEFORE UPDATE OR DELETE ON cooking_confirmations FOR EACH ROW EXECUTE FUNCTION immutable_row();
CREATE TRIGGER trg_cooking_line_immutable BEFORE UPDATE OR DELETE ON cooking_lines FOR EACH ROW EXECUTE FUNCTION immutable_row();
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION immutable_row();

CREATE FUNCTION guard_batch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF OLD.status<>'draft' THEN RAISE EXCEPTION 'INTAKE_BATCH_FINALIZED' USING ERRCODE='23514'; END IF;
    IF TG_OP='UPDATE' AND (NEW.space_id<>OLD.space_id OR NEW.created_by<>OLD.created_by OR NEW.request_key<>OLD.request_key) THEN
        RAISE EXCEPTION 'INTAKE_BATCH_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF TG_OP='UPDATE' AND (NEW.method IS DISTINCT FROM OLD.method OR NEW.source_fingerprint IS DISTINCT FROM OLD.source_fingerprint
           OR NEW.source_object_key IS DISTINCT FROM OLD.source_object_key)
       THEN NEW.revision:=OLD.revision+1; END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_intake_batch_guard BEFORE UPDATE OR DELETE ON intake_batches FOR EACH ROW EXECUTE FUNCTION guard_batch();

CREATE FUNCTION guard_intake_line() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid; v_status text;
BEGIN
    IF TG_OP='DELETE' THEN v_id:=OLD.batch_id; ELSE v_id:=NEW.batch_id; END IF;
    SELECT status INTO v_status FROM intake_batches WHERE id=v_id FOR UPDATE;
    IF v_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'INTAKE_BATCH_FINALIZED' USING ERRCODE='23514'; END IF;
    IF TG_OP='UPDATE' AND (NEW.batch_id<>OLD.batch_id OR NEW.space_id<>OLD.space_id) THEN
        RAISE EXCEPTION 'INTAKE_LINE_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_intake_line_guard BEFORE INSERT OR UPDATE OR DELETE ON intake_lines FOR EACH ROW EXECUTE FUNCTION guard_intake_line();

CREATE FUNCTION bump_intake_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    IF TG_OP='DELETE' THEN v_id:=OLD.batch_id; ELSE v_id:=NEW.batch_id; END IF;
    -- Do not bump when only confirm_intake fills normalized_qty from reviewed input.
    IF TG_OP='UPDATE' AND (to_jsonb(OLD)-'normalized_qty')=(to_jsonb(NEW)-'normalized_qty') THEN RETURN NULL; END IF;
    UPDATE intake_batches SET revision=revision+1 WHERE id=v_id;
    RETURN NULL;
END $$;
CREATE TRIGGER trg_intake_line_revision AFTER INSERT OR UPDATE OR DELETE ON intake_lines FOR EACH ROW EXECUTE FUNCTION bump_intake_revision();

-- ---------- Confirm reviewed intake atomically ----------
CREATE FUNCTION confirm_intake(p_space uuid,p_actor uuid,p_batch_id uuid,p_expected_revision integer,
    p_ack_duplicate_source boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE
    b intake_batches%ROWTYPE; l intake_lines%ROWTYPE; sh shopping_items%ROWTYPE;
    v_kind text; v_op uuid; v_lot uuid; v_qty numeric(18,6);
    v_today date; v_factor numeric; v_dim text; v_base_dim text;
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    SELECT * INTO b FROM intake_batches WHERE space_id=p_space AND id=p_batch_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INTAKE_BATCH_NOT_FOUND'; END IF;
    IF b.status='confirmed' THEN RETURN b.operation_id; END IF; -- safe repeated confirmation
    IF b.status<>'draft' OR b.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'INTAKE_STALE_OR_CANCELLED'; END IF;
    IF EXISTS(SELECT 1 FROM intake_lines WHERE batch_id=b.id AND state='needs_review') OR
       NOT EXISTS(SELECT 1 FROM intake_lines WHERE batch_id=b.id AND state='accepted') THEN
        RAISE EXCEPTION 'INTAKE_REVIEW_REQUIRED';
    END IF;
    IF b.source_fingerprint IS NOT NULL AND NOT coalesce(p_ack_duplicate_source,false) AND EXISTS(
        SELECT 1 FROM intake_batches x WHERE x.space_id=p_space AND x.id<>b.id AND x.status='confirmed'
              AND x.source_fingerprint=b.source_fingerprint
    ) THEN RAISE EXCEPTION 'POSSIBLE_DUPLICATE_SOURCE_REVIEW_REQUIRED'; END IF;

    v_today:=local_day(p_space);
    v_kind:=CASE WHEN b.method='purchase' THEN 'purchase' ELSE 'intake' END;
    INSERT INTO stock_operations(space_id,actor_id,request_key,kind,request_context)
      VALUES(p_space,p_actor,b.request_key,v_kind,jsonb_build_object('batch_id',b.id)) RETURNING id INTO v_op;

    FOR l IN SELECT * FROM intake_lines WHERE batch_id=b.id AND state='accepted' ORDER BY line_no FOR UPDATE
    LOOP
        IF l.food_id IS NULL OR l.quantity_input IS NULL OR l.input_unit_id IS NULL OR l.location_id IS NULL
           OR l.acquired_on IS NULL OR l.acquired_on>v_today THEN RAISE EXCEPTION 'INTAKE_REQUIRED_FIELDS_INVALID'; END IF;
        PERFORM require_food(p_space,l.food_id);
        IF NOT EXISTS(SELECT 1 FROM storage_locations WHERE id=l.location_id AND space_id=p_space AND active)
            THEN RAISE EXCEPTION 'STORAGE_LOCATION_INVALID'; END IF;
        SELECT u.factor_to_base,u.dimension INTO v_factor,v_dim FROM units u WHERE u.id=l.input_unit_id AND u.active;
        SELECT u.dimension INTO v_base_dim FROM foods f JOIN units u ON u.id=f.base_unit_id WHERE f.id=l.food_id;
        IF v_factor IS NULL OR v_dim IS DISTINCT FROM v_base_dim THEN RAISE EXCEPTION 'INCOMPATIBLE_UNITS'; END IF;
        v_qty:=round(l.quantity_input*v_factor,6);
        IF v_qty<=0 THEN RAISE EXCEPTION 'NORMALIZED_QTY_NOT_POSITIVE'; END IF;
        PERFORM validate_reference(l.food_id,p_space,l.location_id,l.reference_use_by_on,l.reference_guideline_id,l.reference_note);

        IF b.method='purchase' AND l.shopping_item_id IS NULL THEN RAISE EXCEPTION 'PURCHASE_LINK_REQUIRED'; END IF;
        IF l.shopping_item_id IS NOT NULL THEN
            IF b.method NOT IN ('purchase','receipt') THEN RAISE EXCEPTION 'SHOPPING_LINK_REQUIRES_PURCHASE_OR_RECEIPT'; END IF;
            SELECT si.* INTO sh FROM shopping_items si JOIN shopping_lists sl ON sl.id=si.list_id
              WHERE si.space_id=p_space AND si.id=l.shopping_item_id AND sl.status IN ('active','completed') FOR UPDATE OF si;
            IF NOT FOUND OR sh.food_id IS DISTINCT FROM l.food_id THEN RAISE EXCEPTION 'SHOPPING_LINK_INVALID'; END IF;
            IF sh.imported_batch_id IS NOT NULL THEN RAISE EXCEPTION 'SHOPPING_ITEM_ALREADY_IMPORTED'; END IF;
            IF b.method='purchase' AND sh.checked_at IS NULL THEN RAISE EXCEPTION 'CHECKLIST_ITEM_NOT_CHECKED'; END IF;
        END IF;
        UPDATE intake_lines SET normalized_qty=v_qty WHERE id=l.id;
        INSERT INTO inventory_lots(space_id,food_id,location_id,intake_line_id,original_qty,remaining_qty,is_estimated,
             acquired_on,actual_expiry_on,reference_use_by_on,reference_guideline_id,reference_note,total_price,currency)
           VALUES(p_space,l.food_id,l.location_id,l.id,v_qty,v_qty,l.is_estimated,l.acquired_on,l.actual_expiry_on,
             l.reference_use_by_on,l.reference_guideline_id,l.reference_note,l.total_price,l.currency)
           RETURNING id INTO v_lot;
        INSERT INTO inventory_movements(space_id,lot_id,operation_id,delta_qty,is_estimated,quantity_after,cost_amount,currency)
           VALUES(p_space,v_lot,v_op,v_qty,l.is_estimated,v_qty,l.total_price,l.currency);
        IF l.shopping_item_id IS NOT NULL THEN
            UPDATE shopping_items SET imported_at=clock_timestamp(),imported_batch_id=b.id
              WHERE id=l.shopping_item_id;
        END IF;
    END LOOP;
    UPDATE intake_batches SET status='confirmed',confirmed_at=clock_timestamp(),confirmed_by=p_actor,operation_id=v_op
      WHERE id=b.id;
    RETURN v_op;
END $$;

-- ---------- Plan snapshots and safe changes ----------
CREATE FUNCTION prepare_meal_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE p meal_plans%ROWTYPE; r recipes%ROWTYPE; v_kind text;
BEGIN
    IF TG_OP='UPDATE' AND OLD.status='cooked' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)
       THEN RAISE EXCEPTION 'COOKED_MEAL_IMMUTABLE' USING ERRCODE='23514'; END IF;
    IF TG_OP='UPDATE' AND (NEW.space_id<>OLD.space_id OR NEW.plan_id<>OLD.plan_id) THEN
       RAISE EXCEPTION 'MEAL_ENTRY_SCOPE_IMMUTABLE' USING ERRCODE='23514'; END IF;
    SELECT * INTO p FROM meal_plans WHERE id=NEW.plan_id AND space_id=NEW.space_id;
    IF NOT FOUND OR NEW.meal_on NOT BETWEEN p.start_on AND p.end_on THEN
       RAISE EXCEPTION 'MEAL_DATE_OUTSIDE_PLAN' USING ERRCODE='23514'; END IF;
    IF TG_OP='INSERT' OR NEW.recipe_id IS DISTINCT FROM OLD.recipe_id OR NEW.servings IS DISTINCT FROM OLD.servings THEN
        SELECT * INTO r FROM recipes WHERE id=NEW.recipe_id;
        SELECT kind INTO v_kind FROM spaces WHERE id=NEW.space_id;
        IF NOT FOUND OR r.id IS NULL OR r.validation_status<>'validated' OR
           (r.visibility<>'public' AND r.space_id<>NEW.space_id) OR
           (r.visibility='private' AND (v_kind<>'personal' OR r.created_by IS DISTINCT FROM
                (SELECT owner_id FROM spaces WHERE id=NEW.space_id))) THEN
            RAISE EXCEPTION 'RECIPE_UNVALIDATED_OR_NOT_SHAREABLE' USING ERRCODE='23514';
        END IF;
        IF NOT EXISTS(SELECT 1 FROM recipe_ingredients WHERE recipe_id=r.id AND NOT optional) OR
           NOT EXISTS(SELECT 1 FROM recipe_steps WHERE recipe_id=r.id) THEN
            RAISE EXCEPTION 'RECIPE_MISSING_REQUIRED_CONTENT' USING ERRCODE='23514';
        END IF;
        NEW.title_snapshot:=r.name;
    END IF;
    IF TG_OP='UPDATE' THEN NEW.revision:=OLD.revision+1; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_meal_entry_prepare BEFORE INSERT OR UPDATE ON meal_entries FOR EACH ROW EXECUTE FUNCTION prepare_meal_entry();

CREATE FUNCTION sync_meal_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF TG_OP='INSERT' OR NEW.recipe_id IS DISTINCT FROM OLD.recipe_id OR NEW.servings IS DISTINCT FROM OLD.servings THEN
        DELETE FROM meal_entry_ingredients WHERE meal_entry_id=NEW.id;
        INSERT INTO meal_entry_ingredients(space_id,meal_entry_id,food_id,planned_qty_base,optional)
          SELECT NEW.space_id,NEW.id,ri.food_id,round(ri.quantity_base*NEW.servings/r.base_servings,6),ri.optional
          FROM recipe_ingredients ri JOIN recipes r ON ri.recipe_id=r.id WHERE ri.recipe_id=NEW.recipe_id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_meal_entry_snapshot AFTER INSERT OR UPDATE OF recipe_id,servings ON meal_entries
    FOR EACH ROW EXECUTE FUNCTION sync_meal_snapshot();

CREATE FUNCTION guard_plan_dates() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.space_id<>OLD.space_id OR NEW.created_by<>OLD.created_by THEN
       RAISE EXCEPTION 'MEAL_PLAN_SCOPE_IMMUTABLE'; END IF;
    IF EXISTS(SELECT 1 FROM meal_entries WHERE plan_id=NEW.id AND meal_on NOT BETWEEN NEW.start_on AND NEW.end_on)
       THEN RAISE EXCEPTION 'PLAN_RANGE_EXCLUDES_EXISTING_MEALS'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_meal_plan_guard BEFORE UPDATE ON meal_plans FOR EACH ROW EXECUTE FUNCTION guard_plan_dates();

-- ---------- FEFO, actual consumption, all-or-nothing ----------
CREATE FUNCTION confirm_cooking(p_space uuid,p_actor uuid,p_meal_entry uuid,p_request_key uuid,
   p_expected_revision integer,p_actual_lines jsonb,p_allow_reference_past boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE
    e meal_entries%ROWTYPE; a record; lot inventory_lots%ROWTYPE;
    v_confirm uuid; v_op uuid; v_old_op uuid; v_remaining numeric(18,6);
    v_take numeric(18,6); v_after numeric(18,6); v_cost numeric(18,2);
    v_today date; v_count integer; v_unique integer;
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    SELECT * INTO e FROM meal_entries WHERE id=p_meal_entry AND space_id=p_space FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'MEAL_NOT_FOUND'; END IF;
    SELECT operation_id INTO v_old_op FROM cooking_confirmations WHERE meal_entry_id=e.id;
    IF FOUND THEN RETURN v_old_op; END IF; -- one confirmation per meal, even a new request key
    IF e.status<>'planned' OR e.revision IS DISTINCT FROM p_expected_revision
       OR NOT EXISTS(SELECT 1 FROM meal_plans WHERE id=e.plan_id AND status='active') THEN
        RAISE EXCEPTION 'MEAL_STALE_OR_NOT_ACTIVE';
    END IF;
    IF p_actual_lines IS NULL OR jsonb_typeof(p_actual_lines)<>'array' OR jsonb_array_length(p_actual_lines) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'ACTUAL_LINES_ARRAY_REQUIRED';
    END IF;
    SELECT count(*),count(DISTINCT x.food_id) INTO v_count,v_unique
       FROM jsonb_to_recordset(p_actual_lines) AS x(food_id uuid,used_qty_base numeric,is_estimated boolean);
    IF v_count<>v_unique OR EXISTS(
       SELECT 1 FROM jsonb_to_recordset(p_actual_lines) AS x(food_id uuid,used_qty_base numeric,is_estimated boolean)
       WHERE x.food_id IS NULL OR x.used_qty_base IS NULL OR x.used_qty_base<0 OR
             x.used_qty_base<>round(x.used_qty_base,6) OR x.used_qty_base>=1000000000000
    ) THEN RAISE EXCEPTION 'ACTUAL_LINE_INVALID_OR_DUPLICATE'; END IF;
    -- Each required planned ingredient must be explicitly confirmed (quantity zero allowed).
    IF EXISTS(SELECT 1 FROM meal_entry_ingredients mi WHERE mi.meal_entry_id=e.id AND NOT mi.optional AND NOT EXISTS(
        SELECT 1 FROM jsonb_to_recordset(p_actual_lines) AS x(food_id uuid,used_qty_base numeric,is_estimated boolean)
        WHERE x.food_id=mi.food_id
    )) THEN RAISE EXCEPTION 'REQUIRED_ACTUAL_LINE_MISSING'; END IF;

    v_today:=local_day(p_space);
    INSERT INTO stock_operations(space_id,actor_id,request_key,kind,request_context)
      VALUES(p_space,p_actor,p_request_key,'cook',jsonb_build_object('meal_entry_id',e.id)) RETURNING id INTO v_op;
    INSERT INTO cooking_confirmations(space_id,meal_entry_id,operation_id,confirmed_by)
      VALUES(p_space,e.id,v_op,p_actor) RETURNING id INTO v_confirm;

    FOR a IN SELECT * FROM jsonb_to_recordset(p_actual_lines)
          AS x(food_id uuid,used_qty_base numeric,is_estimated boolean) ORDER BY x.food_id
    LOOP
        PERFORM require_food(p_space,a.food_id);
        INSERT INTO cooking_lines(space_id,confirmation_id,food_id,used_qty_base,is_estimated)
           VALUES(p_space,v_confirm,a.food_id,a.used_qty_base,coalesce(a.is_estimated,false));
        v_remaining:=a.used_qty_base;
        FOR lot IN SELECT * FROM inventory_lots l
          WHERE l.space_id=p_space AND l.food_id=a.food_id AND l.remaining_qty>0
            AND l.acquired_on<=v_today
            AND (l.actual_expiry_on IS NULL OR l.actual_expiry_on>=v_today)
            AND (l.actual_expiry_on IS NOT NULL OR l.reference_use_by_on IS NULL OR
                 l.reference_use_by_on>=v_today OR coalesce(p_allow_reference_past,false))
          ORDER BY coalesce(l.actual_expiry_on,l.reference_use_by_on) NULLS LAST,l.acquired_on,l.created_at,l.id
          FOR UPDATE
        LOOP
            EXIT WHEN v_remaining=0;
            v_take:=least(v_remaining,lot.remaining_qty);
            v_after:=lot.remaining_qty-v_take;
            v_cost:=CASE WHEN lot.total_price IS NULL THEN NULL ELSE round(lot.total_price*v_take/lot.original_qty,2) END;
            UPDATE inventory_lots SET remaining_qty=v_after WHERE id=lot.id;
            INSERT INTO inventory_movements(space_id,lot_id,operation_id,delta_qty,is_estimated,quantity_after,cost_amount,currency)
              VALUES(p_space,lot.id,v_op,-v_take,lot.is_estimated OR coalesce(a.is_estimated,false),
                v_after,v_cost,lot.currency);
            v_remaining:=v_remaining-v_take;
        END LOOP;
        IF v_remaining>0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_STOCK: food %, shortage %',a.food_id,v_remaining USING ERRCODE='23514';
        END IF;
    END LOOP;
    UPDATE meal_entries SET status='cooked' WHERE id=e.id;
    RETURN v_op; -- no partial writes: any exception aborts entire statement/transaction
END $$;

-- ---------- Selected-lot adjustment, consume/discard ----------
CREATE FUNCTION adjust_inventory(p_space uuid,p_actor uuid,p_lot uuid,p_request_key uuid,
   p_delta numeric,p_kind text,p_reason text,p_is_estimated boolean DEFAULT false,
   p_allow_reference_past boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE l inventory_lots%ROWTYPE; v_op uuid; v_new_lot uuid; v_after numeric(18,6); v_cost numeric(18,2);
DECLARE existing stock_operations%ROWTYPE; v_context jsonb; v_today date;
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    IF p_delta IS NULL OR p_delta=0 OR p_delta<>round(p_delta,6) OR abs(p_delta)>=1000000000000 OR
       p_kind IS NULL OR p_kind NOT IN ('adjust','discard','consume') OR (p_kind<>'adjust' AND p_delta>0) OR nullif(trim(p_reason),'') IS NULL THEN
       RAISE EXCEPTION 'ADJUSTMENT_INVALID';
    END IF;
    v_context:=jsonb_build_object('lot_id',p_lot,'delta',p_delta,'estimated',coalesce(p_is_estimated,false),
      'allow_reference_past',coalesce(p_allow_reference_past,false));
    SELECT * INTO existing FROM stock_operations WHERE space_id=p_space AND request_key=p_request_key;
    IF FOUND THEN
        IF existing.kind<>p_kind OR existing.actor_id<>p_actor OR existing.reason IS DISTINCT FROM p_reason
           OR existing.request_context<>v_context THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_CONFLICT'; END IF;
        RETURN existing.id;
    END IF;
    SELECT * INTO l FROM inventory_lots WHERE id=p_lot AND space_id=p_space FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'LOT_NOT_FOUND'; END IF;
    v_today:=local_day(p_space);
    IF p_kind='consume' AND (l.actual_expiry_on<v_today OR
       (l.actual_expiry_on IS NULL AND l.reference_use_by_on<v_today AND NOT coalesce(p_allow_reference_past,false))) THEN
        RAISE EXCEPTION 'LOT_NOT_ELIGIBLE_FOR_CONSUMPTION';
    END IF;
    INSERT INTO stock_operations(space_id,actor_id,request_key,kind,reason,request_context)
      VALUES(p_space,p_actor,p_request_key,p_kind,p_reason,v_context) RETURNING id INTO v_op;
    IF p_delta>0 THEN
        -- A counted upward correction creates a new adjustment lot; preserves original received quantity/cost.
        INSERT INTO inventory_lots(space_id,food_id,location_id,original_qty,remaining_qty,is_estimated,acquired_on,
             actual_expiry_on,reference_use_by_on,reference_guideline_id,reference_note)
           VALUES(p_space,l.food_id,l.location_id,p_delta,p_delta,coalesce(p_is_estimated,false),
             l.acquired_on,l.actual_expiry_on,l.reference_use_by_on,l.reference_guideline_id,l.reference_note)
           RETURNING id INTO v_new_lot;
        INSERT INTO inventory_movements(space_id,lot_id,operation_id,delta_qty,is_estimated,quantity_after)
           VALUES(p_space,v_new_lot,v_op,p_delta,coalesce(p_is_estimated,false),p_delta);
    ELSE
        v_after:=l.remaining_qty+p_delta;
        IF v_after<0 THEN RAISE EXCEPTION 'INSUFFICIENT_STOCK' USING ERRCODE='23514'; END IF;
        v_cost:=CASE WHEN l.total_price IS NULL THEN NULL ELSE round(l.total_price*(-p_delta)/l.original_qty,2) END;
        UPDATE inventory_lots SET remaining_qty=v_after WHERE id=l.id;
        INSERT INTO inventory_movements(space_id,lot_id,operation_id,delta_qty,is_estimated,quantity_after,cost_amount,currency)
          VALUES(p_space,l.id,v_op,p_delta,l.is_estimated OR coalesce(p_is_estimated,false),v_after,v_cost,l.currency);
    END IF;
    RETURN v_op;
END $$;

CREATE FUNCTION set_lot_details(p_space uuid,p_actor uuid,p_lot uuid,p_location uuid,p_actual_expiry date,
   p_reference_on date,p_guideline uuid,p_reference_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE l inventory_lots%ROWTYPE;
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    SELECT * INTO l FROM inventory_lots WHERE space_id=p_space AND id=p_lot FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM storage_locations WHERE space_id=p_space AND id=p_location AND active)
      THEN RAISE EXCEPTION 'LOT_OR_LOCATION_NOT_FOUND'; END IF;
    PERFORM validate_reference(l.food_id,p_space,p_location,p_reference_on,p_guideline,p_reference_note);
    UPDATE inventory_lots SET location_id=p_location,actual_expiry_on=p_actual_expiry,reference_use_by_on=p_reference_on,
       reference_guideline_id=p_guideline,reference_note=p_reference_note WHERE id=p_lot;
    INSERT INTO audit_logs(actor_id,space_id,event_type,entity_type,entity_id)
       VALUES(p_actor,p_space,'lot_metadata_update','inventory_lot',p_lot);
END $$;

CREATE FUNCTION set_shopping_checked(p_space uuid,p_actor uuid,p_item uuid,p_checked boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    UPDATE shopping_items SET checked_at=CASE WHEN p_checked THEN clock_timestamp() ELSE NULL END,
       checked_by=CASE WHEN p_checked THEN p_actor ELSE NULL END
       WHERE id=p_item AND space_id=p_space AND imported_batch_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'SHOPPING_ITEM_IS_IMPORTED_OR_NOT_FOUND'; END IF;
    -- Intentionally no inventory_lots/operations/movements writes here.
END $$;

-- ---------- Shortage projection: FEFO virtual allocation, no mutation ----------
CREATE FUNCTION meal_shortages(p_space uuid,p_actor uuid,p_from date,p_to date,
   p_include_past_reference boolean DEFAULT false)
RETURNS TABLE(meal_entry_id uuid,meal_on date,food_id uuid,required_qty numeric,
    allocated_qty numeric,estimated_allocated_qty numeric,unknown_date_allocated_qty numeric,
    reference_overdue_allocated_qty numeric,shortage_qty numeric)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE m record; l record; left_by_lot jsonb:='{}'::jsonb; v_left numeric;
DECLARE v_remaining numeric; v_take numeric; v_target date; v_today date;
BEGIN
    PERFORM lock_space(p_space,p_actor,false);
    IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>90 THEN RAISE EXCEPTION 'INVALID_PROJECTION_RANGE'; END IF;
    v_today:=local_day(p_space);
    FOR m IN SELECT e.id AS entry_id,e.meal_on,mi.food_id,mi.planned_qty_base
      FROM meal_plans p JOIN meal_entries e ON e.plan_id=p.id JOIN meal_entry_ingredients mi ON mi.meal_entry_id=e.id
      WHERE p.space_id=p_space AND p.status='active' AND e.status='planned' AND NOT mi.optional
        AND e.meal_on BETWEEN p_from AND p_to
      ORDER BY e.meal_on,CASE e.slot WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 ELSE 3 END,e.created_at,e.id,mi.food_id
    LOOP
        meal_entry_id:=m.entry_id; meal_on:=m.meal_on; food_id:=m.food_id;
        required_qty:=m.planned_qty_base; allocated_qty:=0; estimated_allocated_qty:=0;
        unknown_date_allocated_qty:=0; reference_overdue_allocated_qty:=0;
        v_target:=greatest(v_today,m.meal_on); v_remaining:=required_qty;
        FOR l IN SELECT x.* FROM inventory_lots x
          WHERE x.space_id=p_space AND x.food_id=m.food_id AND x.remaining_qty>0 AND x.acquired_on<=v_target
            AND (x.actual_expiry_on IS NULL OR x.actual_expiry_on>=v_target)
            AND (x.actual_expiry_on IS NOT NULL OR x.reference_use_by_on IS NULL OR
                 x.reference_use_by_on>=v_target OR coalesce(p_include_past_reference,false))
          ORDER BY coalesce(x.actual_expiry_on,x.reference_use_by_on) NULLS LAST,x.acquired_on,x.created_at,x.id
        LOOP
            EXIT WHEN v_remaining=0;
            v_left:=coalesce((left_by_lot->>l.id::text)::numeric,l.remaining_qty);
            CONTINUE WHEN v_left<=0;
            v_take:=least(v_left,v_remaining);
            left_by_lot:=jsonb_set(left_by_lot,ARRAY[l.id::text],to_jsonb(v_left-v_take),true);
            allocated_qty:=allocated_qty+v_take;
            IF l.is_estimated THEN estimated_allocated_qty:=estimated_allocated_qty+v_take; END IF;
            IF l.actual_expiry_on IS NULL AND l.reference_use_by_on IS NULL THEN unknown_date_allocated_qty:=unknown_date_allocated_qty+v_take; END IF;
            IF l.actual_expiry_on IS NULL AND l.reference_use_by_on<v_target THEN reference_overdue_allocated_qty:=reference_overdue_allocated_qty+v_take; END IF;
            v_remaining:=v_remaining-v_take;
        END LOOP;
        shortage_qty:=v_remaining;
        RETURN NEXT;
    END LOOP;
END $$;

CREATE FUNCTION meal_shortages_summary(p_space uuid,p_actor uuid,p_from date,p_to date,
   p_include_past_reference boolean DEFAULT false)
RETURNS TABLE(food_id uuid,food_name text,unit_symbol text,required_qty numeric,allocated_qty numeric,
    estimated_allocated_qty numeric,unknown_date_allocated_qty numeric,shortage_qty numeric)
LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
    SELECT ms.food_id,f.name,u.symbol,sum(ms.required_qty),sum(ms.allocated_qty),
       sum(ms.estimated_allocated_qty),sum(ms.unknown_date_allocated_qty),sum(ms.shortage_qty)
    FROM meal_shortages(p_space,p_actor,p_from,p_to,p_include_past_reference) ms
    JOIN foods f ON f.id=ms.food_id JOIN units u ON u.id=f.base_unit_id
    GROUP BY ms.food_id,f.name,u.symbol
$$;

-- ---------- Read-only stock/statistics views (server must filter active space) ----------
CREATE VIEW stock_summary AS
SELECT l.space_id,l.food_id,f.name AS food_name,f.category_id,u.symbol AS unit_symbol,
    sum(l.remaining_qty) AS total_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE l.is_estimated),0) AS estimated_total_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE l.actual_expiry_on<local_day(l.space_id)),0) AS actual_expired_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE l.actual_expiry_on IS NULL AND l.reference_use_by_on<local_day(l.space_id)),0) AS reference_overdue_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE l.actual_expiry_on IS NULL AND l.reference_use_by_on IS NULL),0) AS unknown_date_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE (l.actual_expiry_on IS NULL OR l.actual_expiry_on>=local_day(l.space_id))
        AND (l.actual_expiry_on IS NOT NULL OR l.reference_use_by_on IS NULL OR l.reference_use_by_on>=local_day(l.space_id))
        AND l.acquired_on<=local_day(l.space_id)),0) AS available_qty,
    coalesce(sum(l.remaining_qty) FILTER(WHERE (l.actual_expiry_on IS NULL OR l.actual_expiry_on>=local_day(l.space_id))
        AND (l.actual_expiry_on IS NOT NULL OR l.reference_use_by_on IS NULL OR l.reference_use_by_on>=local_day(l.space_id))
        AND l.acquired_on<=local_day(l.space_id) AND l.is_estimated),0) AS estimated_available_qty
FROM inventory_lots l JOIN foods f ON f.id=l.food_id JOIN units u ON u.id=f.base_unit_id
WHERE l.remaining_qty>0 GROUP BY l.space_id,l.food_id,f.name,f.category_id,u.symbol;

CREATE VIEW low_stock AS
SELECT t.space_id,t.food_id,f.name AS food_name,u.symbol AS unit_symbol,t.min_qty_base,
       coalesce(s.available_qty,0) AS available_qty
FROM stock_thresholds t JOIN foods f ON f.id=t.food_id JOIN units u ON u.id=f.base_unit_id
LEFT JOIN stock_summary s ON s.space_id=t.space_id AND s.food_id=t.food_id
WHERE coalesce(s.available_qty,0)<t.min_qty_base;

CREATE VIEW inventory_activity_daily AS
SELECT m.space_id,(m.created_at AT TIME ZONE s.timezone)::date AS local_date,
    l.food_id,f.category_id,u.symbol AS unit_symbol,o.kind,m.currency,
    sum(greatest(m.delta_qty,0)) AS quantity_in,
    sum(greatest(-m.delta_qty,0)) AS quantity_out,
    sum(m.cost_amount) AS known_cost_amount,
    count(*) FILTER(WHERE m.cost_amount IS NULL) AS unknown_cost_movements
FROM inventory_movements m JOIN inventory_lots l ON l.id=m.lot_id JOIN stock_operations o ON o.id=m.operation_id
JOIN spaces s ON s.id=m.space_id JOIN foods f ON f.id=l.food_id JOIN units u ON u.id=f.base_unit_id
GROUP BY m.space_id,(m.created_at AT TIME ZONE s.timezone)::date,l.food_id,f.category_id,u.symbol,o.kind,m.currency;

-- ---------- Chat authorization: current-membership interval ----------
CREATE FUNCTION chat_joined_at(p_room uuid,p_actor uuid,p_write boolean DEFAULT false)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT space_id INTO v_space FROM chat_rooms WHERE id=p_room;
    IF NOT FOUND THEN RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    RETURN require_member(v_space,p_actor,p_write);
END $$;

CREATE FUNCTION can_read_chat_message(p_room uuid,p_actor uuid,p_message uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
 SELECT EXISTS(
    SELECT 1 FROM chat_messages m JOIN space_members sm ON sm.space_id=m.space_id AND sm.user_id=p_actor
    JOIN app_users u ON u.id=sm.user_id JOIN spaces s ON s.id=sm.space_id
    WHERE m.room_id=p_room AND m.id=p_message AND sm.status='active' AND m.sent_at>=sm.joined_at
       AND u.disabled_at IS NULL AND s.archived_at IS NULL
 )
$$;

CREATE FUNCTION send_chat_message(p_room uuid,p_actor uuid,p_client_key uuid,p_body text DEFAULT NULL,
   p_reply_to uuid DEFAULT NULL,p_attachment jsonb DEFAULT NULL,p_share jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid; v_joined timestamptz; v_id uuid; old_sent timestamptz; v_recipe uuid; v_plan uuid; v_list uuid;
BEGIN
    SELECT space_id INTO v_space FROM chat_rooms WHERE id=p_room;
    IF NOT FOUND THEN RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    PERFORM lock_space(v_space,p_actor,true);
    v_joined:=chat_joined_at(p_room,p_actor,true);
    SELECT id,sent_at INTO v_id,old_sent FROM chat_messages WHERE room_id=p_room AND sender_id=p_actor AND client_request_key=p_client_key;
    IF FOUND THEN
        IF old_sent<v_joined THEN RAISE EXCEPTION 'CHAT_REQUEST_KEY_CONFLICT'; END IF;
        RETURN v_id;
    END IF;
    IF nullif(trim(p_body),'') IS NULL AND p_attachment IS NULL AND p_share IS NULL THEN RAISE EXCEPTION 'EMPTY_MESSAGE'; END IF;
    IF p_reply_to IS NOT NULL AND NOT can_read_chat_message(p_room,p_actor,p_reply_to) THEN
       RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    INSERT INTO chat_messages(room_id,space_id,sender_id,client_request_key,body,reply_to_id,sent_at)
       VALUES(p_room,v_space,p_actor,p_client_key,nullif(trim(p_body),''),p_reply_to,clock_timestamp())
       RETURNING id INTO v_id;
    IF p_attachment IS NOT NULL THEN
        IF jsonb_typeof(p_attachment)<>'object' THEN RAISE EXCEPTION 'ATTACHMENT_INVALID'; END IF;
        INSERT INTO chat_attachments(room_id,message_id,object_key,mime_type,bytes)
           VALUES(p_room,v_id,p_attachment->>'object_key',p_attachment->>'mime_type',(p_attachment->>'bytes')::integer);
    END IF;
    IF p_share IS NOT NULL THEN
        IF jsonb_typeof(p_share)<>'object' THEN RAISE EXCEPTION 'SHARE_INVALID'; END IF;
        v_recipe:=(p_share->>'recipe_id')::uuid; v_plan:=(p_share->>'meal_plan_id')::uuid; v_list:=(p_share->>'shopping_list_id')::uuid;
        IF v_recipe IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r WHERE r.id=v_recipe AND r.validation_status='validated'
             AND (r.visibility='public' OR (r.visibility='space' AND r.space_id=v_space))) THEN
           RAISE EXCEPTION 'RECIPE_NOT_SHAREABLE' USING ERRCODE='42501'; END IF;
        INSERT INTO chat_shares(message_id,room_id,space_id,recipe_id,meal_plan_id,shopping_list_id,snapshot)
           VALUES(v_id,p_room,v_space,v_recipe,v_plan,v_list,p_share->'snapshot');
    END IF;
    RETURN v_id;
END $$;

CREATE FUNCTION read_chat_messages(p_room uuid,p_actor uuid,p_before_time timestamptz DEFAULT NULL,
   p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS TABLE(id uuid,sender_id uuid,sender_name text,body text,reply_to_id uuid,sent_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before_time IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'INVALID_CURSOR'; END IF;
    RETURN QUERY SELECT m.id,m.sender_id,u.display_name,m.body,
         CASE WHEN reply.sent_at>=v_joined THEN m.reply_to_id ELSE NULL END,
         m.sent_at
      FROM chat_messages m JOIN app_users u ON u.id=m.sender_id
      LEFT JOIN chat_messages reply ON reply.room_id=m.room_id AND reply.id=m.reply_to_id
      WHERE m.room_id=p_room AND m.sent_at>=v_joined AND
          (p_before_time IS NULL OR (m.sent_at,m.id)<(p_before_time,p_before_id))
      ORDER BY m.sent_at DESC,m.id DESC LIMIT p_limit;
END $$;

CREATE FUNCTION read_chat_pins(p_room uuid,p_actor uuid)
RETURNS TABLE(message_id uuid,pinned_by uuid,pinned_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    RETURN QUERY SELECT cp.message_id,cp.pinned_by,cp.pinned_at
      FROM chat_pins cp JOIN chat_messages m ON m.room_id=cp.room_id AND m.id=cp.message_id
      WHERE cp.room_id=p_room AND m.sent_at>=v_joined ORDER BY cp.pinned_at DESC;
END $$;

CREATE FUNCTION read_chat_attachments(p_room uuid,p_actor uuid,p_message uuid)
RETURNS TABLE(id uuid,object_key text,mime_type text,bytes integer)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM chat_joined_at(p_room,p_actor,false);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT a.id,a.object_key,a.mime_type,a.bytes FROM chat_attachments a WHERE a.room_id=p_room AND a.message_id=p_message;
END $$;
CREATE FUNCTION read_chat_reactions(p_room uuid,p_actor uuid,p_message uuid)
RETURNS TABLE(user_id uuid,reaction text,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM chat_joined_at(p_room,p_actor,false);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT r.user_id,r.reaction,r.created_at FROM chat_reactions r WHERE r.room_id=p_room AND r.message_id=p_message;
END $$;

CREATE FUNCTION read_chat_share(p_room uuid,p_actor uuid,p_message uuid)
RETURNS TABLE(recipe_id uuid,meal_plan_id uuid,shopping_list_id uuid,snapshot jsonb)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM chat_joined_at(p_room,p_actor,false);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT s.recipe_id,s.meal_plan_id,s.shopping_list_id,s.snapshot
      FROM chat_shares s WHERE s.room_id=p_room AND s.message_id=p_message
      AND (s.recipe_id IS NULL OR EXISTS (SELECT 1 FROM recipes r WHERE r.id=s.recipe_id AND r.validation_status='validated'
         AND (r.visibility='public' OR (r.visibility='space' AND r.space_id=s.space_id))))
      AND (s.meal_plan_id IS NULL OR EXISTS(SELECT 1 FROM meal_plans p WHERE p.id=s.meal_plan_id AND p.space_id=s.space_id))
      AND (s.shopping_list_id IS NULL OR EXISTS(SELECT 1 FROM shopping_lists l WHERE l.id=s.shopping_list_id AND l.space_id=s.space_id));
END $$;

CREATE FUNCTION set_chat_pin(p_room uuid,p_actor uuid,p_message uuid,p_pinned boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT space_id INTO v_space FROM chat_rooms WHERE id=p_room;
    PERFORM lock_space(v_space,p_actor,true);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    IF p_pinned THEN INSERT INTO chat_pins(room_id,space_id,message_id,pinned_by)
        VALUES(p_room,v_space,p_message,p_actor) ON CONFLICT(room_id,message_id) DO NOTHING;
    ELSE DELETE FROM chat_pins WHERE room_id=p_room AND message_id=p_message; END IF;
END $$;

CREATE FUNCTION set_chat_reaction(p_room uuid,p_actor uuid,p_message uuid,p_reaction text,p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT space_id INTO v_space FROM chat_rooms WHERE id=p_room;
    PERFORM lock_space(v_space,p_actor,true);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    IF p_enabled THEN INSERT INTO chat_reactions(room_id,space_id,message_id,user_id,reaction)
        VALUES(p_room,v_space,p_message,p_actor,p_reaction) ON CONFLICT(message_id,user_id,reaction) DO NOTHING;
    ELSE DELETE FROM chat_reactions WHERE room_id=p_room AND message_id=p_message AND user_id=p_actor AND reaction=p_reaction; END IF;
END $$;

CREATE FUNCTION mark_chat_read(p_room uuid,p_actor uuid,p_message uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM chat_joined_at(p_room,p_actor,false);
    IF NOT can_read_chat_message(p_room,p_actor,p_message) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    -- Monotone lexicographic (time,id) cursor, never moves backward.
    UPDATE chat_members cm SET last_read_message_id=p_message
      WHERE cm.room_id=p_room AND cm.user_id=p_actor AND
      (cm.last_read_message_id IS NULL OR EXISTS(
        SELECT 1 FROM chat_messages old JOIN chat_messages newer ON newer.id=p_message AND newer.room_id=p_room
          WHERE old.id=cm.last_read_message_id AND old.room_id=p_room AND (old.sent_at,old.id)<(newer.sent_at,newer.id)
      ));
END $$;

CREATE FUNCTION chat_unread_count(p_room uuid,p_actor uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz; v_count bigint;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    SELECT count(*) INTO v_count FROM chat_messages m
    LEFT JOIN chat_members cm ON cm.room_id=m.room_id AND cm.user_id=p_actor
    LEFT JOIN chat_messages old ON old.room_id=cm.room_id AND old.id=cm.last_read_message_id
    WHERE m.room_id=p_room AND m.sent_at>=v_joined AND m.sender_id<>p_actor
       AND (old.id IS NULL OR (m.sent_at,m.id)>(old.sent_at,old.id));
    RETURN v_count;
END $$;

CREATE FUNCTION set_chat_mute(p_room uuid,p_actor uuid,p_muted boolean,p_until timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM chat_joined_at(p_room,p_actor,false);
    IF p_muted IS NULL OR (p_until IS NOT NULL AND NOT p_muted) THEN RAISE EXCEPTION 'INVALID_MUTE_VALUE'; END IF;
    UPDATE chat_members SET muted=p_muted,muted_until=p_until WHERE room_id=p_room AND user_id=p_actor;
END $$;

-- Private AI history: only conversation owner in active space; no join to group chat tables.
CREATE FUNCTION read_ai_messages(p_conversation uuid,p_actor uuid,p_limit integer DEFAULT 100)
RETURNS TABLE(id uuid,role text,content text,structured_result jsonb,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT c.space_id INTO v_space FROM ai_conversations c WHERE c.id=p_conversation AND c.user_id=p_actor;
    IF NOT FOUND THEN RAISE EXCEPTION 'AI_CONVERSATION_NOT_FOUND' USING ERRCODE='42501'; END IF;
    PERFORM require_member(v_space,p_actor,false);
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_LIMIT'; END IF;
    RETURN QUERY SELECT m.id,m.role,m.content,m.structured_result,m.created_at FROM ai_messages m
     WHERE m.conversation_id=p_conversation AND m.user_id=p_actor ORDER BY m.created_at DESC,m.id DESC LIMIT p_limit;
END $$;

CREATE FUNCTION read_notifications(p_actor uuid,p_limit integer DEFAULT 100)
RETURNS SETOF notifications LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR NOT EXISTS(SELECT 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL)
      THEN RAISE EXCEPTION 'NOTIFICATION_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    RETURN QUERY SELECT n.* FROM notifications n WHERE n.user_id=p_actor
      AND (n.space_id IS NULL OR EXISTS(SELECT 1 FROM space_members m JOIN spaces s ON s.id=m.space_id
             WHERE m.space_id=n.space_id AND m.user_id=p_actor AND m.status='active' AND s.archived_at IS NULL))
      AND (n.kind<>'chat' OR can_read_chat_message(n.chat_room_id,p_actor,n.chat_message_id))
      ORDER BY n.created_at DESC,n.id DESC LIMIT p_limit;
END $$;

-- Prevent catalog publication of a recipe still containing a custom food from another scope.
CREATE FUNCTION guard_recipe_validation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NEW.validation_status='validated' THEN
        IF NOT EXISTS(SELECT 1 FROM recipe_ingredients WHERE recipe_id=NEW.id AND NOT optional)
          OR NOT EXISTS(SELECT 1 FROM recipe_steps WHERE recipe_id=NEW.id) THEN
          RAISE EXCEPTION 'RECIPE_MISSING_REQUIRED_CONTENT' USING ERRCODE='23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_recipe_validation BEFORE INSERT OR UPDATE OF validation_status ON recipes FOR EACH ROW EXECUTE FUNCTION guard_recipe_validation();

CREATE FUNCTION invalidate_changed_recipe() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    IF TG_OP='DELETE' THEN v_id:=OLD.recipe_id; ELSE v_id:=NEW.recipe_id; END IF;
    IF TG_OP='UPDATE' AND NEW.recipe_id<>OLD.recipe_id THEN RAISE EXCEPTION 'RECIPE_LINE_IDENTITY_IMMUTABLE'; END IF;
    UPDATE recipes SET validation_status='draft',updated_at=clock_timestamp() WHERE id=v_id AND validation_status='validated';
    RETURN NULL;
END $$;
CREATE TRIGGER trg_recipe_ingredient_invalidate AFTER INSERT OR UPDATE OR DELETE ON recipe_ingredients FOR EACH ROW EXECUTE FUNCTION invalidate_changed_recipe();
CREATE TRIGGER trg_recipe_step_invalidate AFTER INSERT OR UPDATE OR DELETE ON recipe_steps FOR EACH ROW EXECUTE FUNCTION invalidate_changed_recipe();

CREATE FUNCTION guard_recipe_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF EXISTS(SELECT 1 FROM recipe_ingredients i JOIN foods f ON f.id=i.food_id
       WHERE i.recipe_id=NEW.id AND f.space_id IS NOT NULL AND f.space_id IS DISTINCT FROM NEW.space_id) THEN
       RAISE EXCEPTION 'RECIPE_INGREDIENT_SCOPE_CONFLICT' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_recipe_scope BEFORE UPDATE OF space_id,visibility ON recipes FOR EACH ROW EXECUTE FUNCTION guard_recipe_scope();

CREATE FUNCTION guard_space_kind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.kind<>OLD.kind THEN RAISE EXCEPTION 'SPACE_KIND_IMMUTABLE'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_space_kind BEFORE UPDATE OF kind ON spaces FOR EACH ROW EXECUTE FUNCTION guard_space_kind();

CREATE FUNCTION guard_diner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM space_members WHERE space_id=NEW.space_id AND user_id=NEW.user_id AND status='active') THEN
       RAISE EXCEPTION 'DINER_NOT_ACTIVE_MEMBER' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_diner_membership BEFORE INSERT OR UPDATE OF space_id,user_id ON meal_diners FOR EACH ROW EXECUTE FUNCTION guard_diner();

CREATE FUNCTION guard_imported_shopping() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.imported_batch_id IS NOT NULL THEN RAISE EXCEPTION 'IMPORTED_SHOPPING_HISTORY_IMMUTABLE'; END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF NEW.space_id<>OLD.space_id OR NEW.list_id<>OLD.list_id THEN RAISE EXCEPTION 'SHOPPING_ITEM_SCOPE_IMMUTABLE'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_shopping_item_guard BEFORE UPDATE OR DELETE ON shopping_items FOR EACH ROW EXECUTE FUNCTION guard_imported_shopping();

CREATE FUNCTION revoke_invitation(p_space uuid,p_actor uuid,p_invitation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true); PERFORM require_owner(p_space,p_actor);
    UPDATE space_invitations SET status='revoked' WHERE id=p_invitation AND space_id=p_space AND status='pending';
    IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_NOT_REVOCABLE'; END IF;
END $$;

CREATE FUNCTION cancel_intake(p_space uuid,p_actor uuid,p_batch uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    UPDATE intake_batches SET status='cancelled' WHERE p_space=space_id AND id=p_batch AND status='draft';
    IF NOT FOUND THEN RAISE EXCEPTION 'INTAKE_NOT_CANCELLABLE'; END IF;
END $$;

CREATE FUNCTION cancel_meal_entry(p_space uuid,p_actor uuid,p_meal uuid,p_expected_revision integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    PERFORM lock_space(p_space,p_actor,true);
    UPDATE meal_entries SET status='cancelled' WHERE id=p_meal AND space_id=p_space AND status='planned' AND revision=p_expected_revision;
    IF NOT FOUND THEN RAISE EXCEPTION 'MEAL_NOT_CANCELLABLE_OR_STALE'; END IF;
END $$;

CREATE FUNCTION require_global_admin(p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM app_users WHERE id=p_actor AND role='admin' AND disabled_at IS NULL) THEN
       RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501';
    END IF;
END $$;

CREATE FUNCTION create_ai_conversation(p_space uuid,p_actor uuid,p_title text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
    PERFORM require_member(p_space,p_actor,false);
    INSERT INTO ai_conversations(space_id,user_id,title) VALUES(p_space,p_actor,p_title) RETURNING id INTO v_id;
    RETURN v_id;
END $$;

CREATE FUNCTION append_ai_message(p_conversation uuid,p_actor uuid,p_role text,p_content text,p_client_key uuid,
    p_structured_result jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid; v_id uuid; v_existing ai_messages%ROWTYPE;
BEGIN
    SELECT space_id INTO v_space FROM ai_conversations WHERE id=p_conversation AND user_id=p_actor AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'AI_CONVERSATION_NOT_FOUND' USING ERRCODE='42501'; END IF;
    PERFORM require_member(v_space,p_actor,false);
    IF p_role NOT IN ('user','assistant') OR p_client_key IS NULL OR nullif(trim(p_content),'') IS NULL OR length(p_content)>32000 THEN
       RAISE EXCEPTION 'AI_MESSAGE_INVALID'; END IF;
    SELECT * INTO v_existing FROM ai_messages WHERE conversation_id=p_conversation AND client_request_key=p_client_key;
    IF FOUND THEN
        IF v_existing.role<>p_role OR v_existing.content<>p_content OR v_existing.structured_result IS DISTINCT FROM p_structured_result THEN
          RAISE EXCEPTION 'IDEMPOTENCY_KEY_CONFLICT'; END IF;
        RETURN v_existing.id;
    END IF;
    INSERT INTO ai_messages(conversation_id,space_id,user_id,role,content,client_request_key,structured_result)
       VALUES(p_conversation,v_space,p_actor,p_role,p_content,p_client_key,p_structured_result) RETURNING id INTO v_id;
    RETURN v_id;
END $$;

CREATE FUNCTION push_is_enabled(p_user uuid,p_kind text,p_at timestamptz DEFAULT statement_timestamp())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
  SELECT coalesce((
    SELECT np.push_enabled AND NOT (
      np.quiet_from IS NOT NULL AND np.quiet_from<>np.quiet_until AND CASE
        WHEN np.quiet_from<np.quiet_until THEN clock.local_time>=np.quiet_from AND clock.local_time<np.quiet_until
        ELSE clock.local_time>=np.quiet_from OR clock.local_time<np.quiet_until END
    ) FROM notification_preferences np JOIN app_users u ON u.id=np.user_id AND u.disabled_at IS NULL
    LEFT JOIN user_preferences pref ON pref.user_id=u.id
    CROSS JOIN LATERAL (SELECT (p_at AT TIME ZONE coalesce(pref.timezone,'Asia/Ho_Chi_Minh'))::time AS local_time) clock
    WHERE np.user_id=p_user AND np.kind=p_kind
  ),false)
$$;

-- Trusted server fan-out only. Return IDs/settings, not message content.
CREATE FUNCTION eligible_chat_recipients(p_room uuid,p_message uuid)
RETURNS TABLE(user_id uuid,in_app_enabled boolean,push_allowed boolean)
LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
 SELECT sm.user_id,coalesce(np.in_app_enabled,true),
        push_is_enabled(sm.user_id,'chat') AND NOT (
          coalesce(cm.muted,false) AND (cm.muted_until IS NULL OR cm.muted_until>statement_timestamp())
        )
 FROM chat_messages m JOIN space_members sm ON sm.space_id=m.space_id
 JOIN spaces s ON s.id=sm.space_id AND s.archived_at IS NULL
 JOIN app_users u ON u.id=sm.user_id AND u.disabled_at IS NULL
 LEFT JOIN chat_members cm ON cm.room_id=m.room_id AND cm.user_id=sm.user_id
 LEFT JOIN notification_preferences np ON np.user_id=sm.user_id AND np.kind='chat'
 WHERE m.room_id=p_room AND m.id=p_message AND sm.status='active' AND m.sent_at>=sm.joined_at AND sm.user_id<>m.sender_id
$$;

CREATE FUNCTION may_deliver_notification(p_notification uuid,p_subscription uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM notifications n JOIN push_subscriptions ps ON ps.user_id=n.user_id AND ps.id=p_subscription AND ps.enabled
    JOIN app_users u ON u.id=n.user_id AND u.disabled_at IS NULL
    WHERE n.id=p_notification AND push_is_enabled(n.user_id,n.kind)
      AND (n.space_id IS NULL OR EXISTS(SELECT 1 FROM space_members m JOIN spaces s ON s.id=m.space_id
         WHERE m.space_id=n.space_id AND m.user_id=n.user_id AND m.status='active' AND s.archived_at IS NULL))
      AND (n.kind<>'chat' OR EXISTS(SELECT 1 FROM eligible_chat_recipients(n.chat_room_id,n.chat_message_id) e
          WHERE e.user_id=n.user_id AND e.push_allowed))
  )
$$;

CREATE FUNCTION mark_notification_read(p_actor uuid,p_notification uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE n notifications%ROWTYPE;
BEGIN
    SELECT * INTO n FROM notifications WHERE id=p_notification AND user_id=p_actor;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM app_users WHERE id=p_actor AND disabled_at IS NULL) THEN
       RAISE EXCEPTION 'NOTIFICATION_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    IF n.space_id IS NOT NULL THEN PERFORM require_member(n.space_id,p_actor,false); END IF;
    IF n.kind='chat' AND NOT can_read_chat_message(n.chat_room_id,p_actor,n.chat_message_id) THEN
      RAISE EXCEPTION 'NOTIFICATION_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    UPDATE notifications SET read_at=coalesce(read_at,clock_timestamp()) WHERE id=n.id;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA bep_nha FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA bep_nha FROM PUBLIC;
COMMIT;
