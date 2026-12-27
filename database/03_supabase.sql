-- Bếp Nhà v0.5 — Supabase-only overlay. Run as project migration owner (postgres)
-- AFTER 01_schema.sql and 02_functions.sql, BEFORE any real users.
-- Do not run 90_demo_seed.sql on the production cloud. API roles have zero access.
-- Deliberately no password or login credential in this file.

BEGIN;
SET LOCAL search_path TO pg_catalog,bep_nha;
ALTER TABLE bep_nha.app_users ALTER COLUMN auth_user_id SET NOT NULL;
ALTER TABLE bep_nha.app_users ADD CONSTRAINT fk_app_user_supabase_auth
  FOREIGN KEY(auth_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;

-- Server-only roles. Created NOLOGIN; activate credentials when Express/worker is deployed.
-- Default role options: no superuser, no bypassrls, no replication, no role/db creation.
CREATE ROLE bep_nha_backend NOLOGIN NOINHERIT;
CREATE ROLE bep_nha_worker NOLOGIN NOINHERIT;

REVOKE ALL ON SCHEMA bep_nha FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA bep_nha FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA bep_nha FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Explicitly defend against accidental grants to standard Supabase API roles.
DO $$
DECLARE r text; t record;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA bep_nha FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA bep_nha FROM %I',r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA bep_nha FROM %I',r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE ALL ON TABLES FROM %I',r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE EXECUTE ON FUNCTIONS FROM %I',r);
    END IF;
  END LOOP;
  -- Extra defense if a table is accidentally exposed: default-deny RLS.
  -- These INTERNAL policies give only the trusted server/worker roles access where table GRANT also allows.
  -- They are NOT end-user RLS policies: Express must still enforce actor/space filters on every ordinary CRUD.
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='bep_nha' LOOP
    EXECUTE format('ALTER TABLE bep_nha.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    EXECUTE format('CREATE POLICY internal_backend ON bep_nha.%I TO bep_nha_backend USING (true) WITH CHECK (true)',t.tablename);
    EXECUTE format('CREATE POLICY internal_worker ON bep_nha.%I TO bep_nha_worker USING (true) WITH CHECK (true)',t.tablename);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA bep_nha TO bep_nha_backend,bep_nha_worker;
-- Trusted server read access: generic reads scoped by Express; no raw chat/AI/notification histories.
GRANT SELECT ON
  bep_nha.app_users,bep_nha.user_preferences,bep_nha.spaces,bep_nha.space_members,bep_nha.user_widget_settings,
  bep_nha.categories,bep_nha.units,bep_nha.foods,bep_nha.food_aliases,bep_nha.barcode_products,
  bep_nha.storage_locations,bep_nha.storage_guidelines,bep_nha.stock_thresholds,bep_nha.user_food_preferences,
  bep_nha.stock_operations,bep_nha.intake_batches,bep_nha.intake_lines,bep_nha.inventory_lots,bep_nha.inventory_movements,
  bep_nha.recipes,bep_nha.recipe_ingredients,bep_nha.recipe_steps,
  bep_nha.meal_plans,bep_nha.meal_entries,bep_nha.meal_entry_ingredients,bep_nha.meal_diners,
  bep_nha.cooking_confirmations,bep_nha.cooking_lines,bep_nha.shopping_lists,bep_nha.shopping_items,bep_nha.shopping_item_meals,
  bep_nha.chat_rooms,bep_nha.notification_preferences,bep_nha.audit_logs,
  bep_nha.stock_summary,bep_nha.low_stock,bep_nha.inventory_activity_daily
TO bep_nha_backend;
GRANT SELECT(id,space_id,invited_by,invited_user_id,invitee_email,intended_role,status,created_at,expires_at,accepted_at)
  ON bep_nha.space_invitations TO bep_nha_backend;
GRANT SELECT(id,space_id,user_id,title,created_at,archived_at) ON bep_nha.ai_conversations TO bep_nha_backend;
GRANT SELECT(id,user_id,enabled,last_seen_at,created_at) ON bep_nha.push_subscriptions TO bep_nha_backend;

-- CRUD by trusted Express services with explicit membership or admin checks + parameterized queries.
-- Protect actual stock quantity, ledger, confirmed states, membership interval, chat histories and actor role.
GRANT UPDATE(display_name,avatar_object_key) ON bep_nha.app_users TO bep_nha_backend;
GRANT UPDATE(name,timezone) ON bep_nha.spaces TO bep_nha_backend;
GRANT INSERT,UPDATE,DELETE ON
  bep_nha.user_preferences,bep_nha.user_food_preferences,bep_nha.user_widget_settings,
  bep_nha.notification_preferences,bep_nha.stock_thresholds,bep_nha.storage_locations,
  bep_nha.recipes,bep_nha.recipe_ingredients,bep_nha.recipe_steps,
  bep_nha.meal_plans,bep_nha.meal_diners,bep_nha.shopping_lists,bep_nha.shopping_item_meals
TO bep_nha_backend;
-- Global reference mutations MUST be gated by require_global_admin(actor) in the Express admin route.
-- Scoped custom food mutations must check active workspace membership.
GRANT INSERT,UPDATE ON bep_nha.categories,bep_nha.units,bep_nha.foods,bep_nha.food_aliases,
  bep_nha.barcode_products,bep_nha.storage_guidelines TO bep_nha_backend;
GRANT INSERT(id,space_id,created_by,method,request_key,source_object_key,source_fingerprint)
  ON bep_nha.intake_batches TO bep_nha_backend;
GRANT UPDATE(method,source_object_key,source_fingerprint) ON bep_nha.intake_batches TO bep_nha_backend;
GRANT INSERT(id,space_id,batch_id,line_no,raw_name,food_id,quantity_input,input_unit_id,is_estimated,
  location_id,acquired_on,actual_expiry_on,reference_use_by_on,reference_guideline_id,reference_note,total_price,
  currency,shopping_item_id,state,recognized_payload)
  ON bep_nha.intake_lines TO bep_nha_backend;
GRANT UPDATE(line_no,raw_name,food_id,quantity_input,input_unit_id,is_estimated,location_id,acquired_on,
  actual_expiry_on,reference_use_by_on,reference_guideline_id,reference_note,total_price,currency,shopping_item_id,
  state,recognized_payload) ON bep_nha.intake_lines TO bep_nha_backend;
GRANT DELETE ON bep_nha.intake_lines TO bep_nha_backend;
GRANT INSERT(id,space_id,plan_id,recipe_id,meal_on,slot,servings) ON bep_nha.meal_entries TO bep_nha_backend;
GRANT UPDATE(recipe_id,meal_on,slot,servings) ON bep_nha.meal_entries TO bep_nha_backend;
GRANT INSERT(id,space_id,list_id,food_id,origin,needed_qty_base,is_estimated,estimated_total_price,currency)
 ON bep_nha.shopping_items TO bep_nha_backend;
GRANT UPDATE(food_id,origin,needed_qty_base,is_estimated,estimated_total_price,currency)
 ON bep_nha.shopping_items TO bep_nha_backend;
GRANT DELETE ON bep_nha.shopping_items TO bep_nha_backend;
GRANT INSERT(id,user_id,endpoint,p256dh,auth_secret,enabled,last_seen_at)
 ON bep_nha.push_subscriptions TO bep_nha_backend;
GRANT UPDATE(endpoint,p256dh,auth_secret,enabled,last_seen_at) ON bep_nha.push_subscriptions TO bep_nha_backend;
GRANT INSERT(actor_id,space_id,event_type,entity_type,entity_id,metadata) ON bep_nha.audit_logs TO bep_nha_backend;

-- Explicit, allowlisted backend procedures; no broad EXECUTE grant.
GRANT EXECUTE ON FUNCTION
    bep_nha.ensure_profile(uuid,text),
    bep_nha.create_space(uuid,text,text,text),
    bep_nha.require_member(uuid,uuid,boolean),
    bep_nha.lock_space(uuid,uuid,boolean),
    bep_nha.require_owner(uuid,uuid),
    bep_nha.require_global_admin(uuid),
    bep_nha.issue_invitation(uuid,uuid,text,timestamptz,text,uuid,text),
    bep_nha.accept_invitation(uuid,text,text),
    bep_nha.revoke_invitation(uuid,uuid,uuid),
    bep_nha.revoke_member(uuid,uuid,uuid),
    bep_nha.change_member_role(uuid,uuid,uuid,text),
    bep_nha.confirm_intake(uuid,uuid,uuid,integer,boolean),
    bep_nha.cancel_intake(uuid,uuid,uuid),
    bep_nha.confirm_cooking(uuid,uuid,uuid,uuid,integer,jsonb,boolean),
    bep_nha.adjust_inventory(uuid,uuid,uuid,uuid,numeric,text,text,boolean,boolean),
    bep_nha.set_lot_details(uuid,uuid,uuid,uuid,date,date,uuid,text),
    bep_nha.set_shopping_checked(uuid,uuid,uuid,boolean),
    bep_nha.cancel_meal_entry(uuid,uuid,uuid,integer),
    bep_nha.meal_shortages(uuid,uuid,date,date,boolean),
    bep_nha.meal_shortages_summary(uuid,uuid,date,date,boolean),
    bep_nha.local_day(uuid),
    bep_nha.send_chat_message(uuid,uuid,uuid,text,uuid,jsonb,jsonb),
    bep_nha.can_read_chat_message(uuid,uuid,uuid),
    bep_nha.read_chat_messages(uuid,uuid,timestamptz,uuid,integer),
    bep_nha.read_chat_pins(uuid,uuid),
    bep_nha.read_chat_attachments(uuid,uuid,uuid),
    bep_nha.read_chat_reactions(uuid,uuid,uuid),
    bep_nha.read_chat_share(uuid,uuid,uuid),
    bep_nha.set_chat_pin(uuid,uuid,uuid,boolean),
    bep_nha.set_chat_reaction(uuid,uuid,uuid,text,boolean),
    bep_nha.mark_chat_read(uuid,uuid,uuid),
    bep_nha.chat_unread_count(uuid,uuid),
    bep_nha.set_chat_mute(uuid,uuid,boolean,timestamptz),
    bep_nha.eligible_chat_recipients(uuid,uuid),
    bep_nha.create_ai_conversation(uuid,uuid,text),
    bep_nha.append_ai_message(uuid,uuid,text,text,uuid,jsonb),
    bep_nha.read_ai_messages(uuid,uuid,integer),
    bep_nha.read_notifications(uuid,integer),
    bep_nha.mark_notification_read(uuid,uuid)
TO bep_nha_backend;

-- Separate trusted worker: stock/plan reminders, queued push, no raw group or assistant histories.
GRANT SELECT ON bep_nha.spaces,bep_nha.space_members,bep_nha.user_preferences,bep_nha.notification_preferences,
 bep_nha.foods,bep_nha.units,bep_nha.inventory_lots,bep_nha.stock_summary,bep_nha.low_stock,
 bep_nha.meal_plans,bep_nha.meal_entries,bep_nha.notifications,bep_nha.push_subscriptions,bep_nha.push_deliveries
 TO bep_nha_worker;
GRANT INSERT ON bep_nha.notifications,bep_nha.push_deliveries TO bep_nha_worker;
GRANT UPDATE(push_state,push_sent_at) ON bep_nha.notifications TO bep_nha_worker;
GRANT UPDATE(status,attempt_count,last_attempt_at,sent_at,provider_message_id) ON bep_nha.push_deliveries TO bep_nha_worker;
GRANT UPDATE(enabled,last_seen_at) ON bep_nha.push_subscriptions TO bep_nha_worker;
GRANT EXECUTE ON FUNCTION bep_nha.local_day(uuid),bep_nha.eligible_chat_recipients(uuid,uuid),
 bep_nha.may_deliver_notification(uuid,uuid),bep_nha.push_is_enabled(uuid,text,timestamptz)
 TO bep_nha_worker;

COMMIT;
