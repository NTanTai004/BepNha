-- Cloud SQL Editor only: run with migration owner after 01–04 and optionally 06.
-- No login credentials or real personal data. The two Auth FK placeholders contain IDs only,
-- no email/password/identity/token. They and every synthetic business row are rolled back.
-- This checks business procedures on real Postgres; it is NOT a remote runtime-role login test.
-- Do not run in a shared production transaction or remove the final ROLLBACK.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$
DECLARE
  auth_a constant uuid := '9b7048b1-fbe9-4f87-9d6a-b57b57b3d90a';
  auth_b constant uuid := '9b7048b1-fbe9-4f87-9d6a-b57b57b3d90b';
  actor_a uuid; actor_b uuid; s uuid; s_other uuid; loc uuid; rice uuid; g uuid; kg uuid;
  batch uuid; rev integer; op uuid; repeat_op uuid; r uuid; plan_id_v uuid; meal1 uuid; meal2 uuid;
  lot_a uuid; lot_b uuid; v_today date; purchase_batch uuid; list_v uuid; item_v uuid; key_v uuid;
  room uuid; old_msg uuid; new_msg uuid; msg_count bigint; con uuid;
BEGIN
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN(auth_a,auth_b)) THEN RAISE EXCEPTION 'Synthetic fixture UUID collision'; END IF;
  INSERT INTO auth.users(id) VALUES(auth_a),(auth_b);
  actor_a:=ensure_profile(auth_a,'Synthetic cloud QA A');
  actor_b:=ensure_profile(auth_b,'Synthetic cloud QA B');
  IF ensure_profile(auth_a,'Same fixture') <> actor_a THEN RAISE EXCEPTION 'PROFILE_IDEMPOTENCY'; END IF;
  IF to_regprocedure('bep_nha.convert_personal_to_household(uuid,uuid,text,text)') IS NOT NULL THEN
    SELECT id INTO STRICT s FROM spaces WHERE owner_id=actor_a AND archived_at IS NULL;
    s:=convert_personal_to_household(actor_a,s,'Synthetic cloud QA family',NULL);
    SELECT id INTO STRICT s_other FROM spaces WHERE owner_id=actor_b AND archived_at IS NULL;
  ELSE
    s:=create_space(actor_a,'household','Synthetic cloud QA family');
    s_other:=create_space(actor_b,'personal','Synthetic cloud QA B personal');
  END IF;
  SELECT id INTO STRICT rice FROM foods WHERE space_id IS NULL AND name='Gạo trắng';
  SELECT id INTO STRICT g FROM units WHERE symbol='g';
  SELECT id INTO STRICT kg FROM units WHERE symbol='kg';
  SELECT id INTO STRICT loc FROM storage_locations WHERE space_id=s AND storage_type='pantry';
  v_today:=local_day(s);
  INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,actor_a,'manual',gen_random_uuid()) RETURNING id INTO batch;
  INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,actual_expiry_on,state)
    VALUES(s,batch,1,rice,0.2,kg,loc,v_today,v_today+2,'accepted'),(s,batch,2,rice,0.15,kg,loc,v_today,v_today+10,'accepted');
  IF EXISTS(SELECT 1 FROM inventory_lots WHERE space_id=s) THEN RAISE EXCEPTION 'DRAFT_WROTE_INVENTORY'; END IF;
  SELECT revision INTO STRICT rev FROM intake_batches WHERE id=batch;
  op:=confirm_intake(s,actor_a,batch,rev,false);
  repeat_op:=confirm_intake(s,actor_a,batch,rev,false);
  IF op IS DISTINCT FROM repeat_op OR (SELECT count(*) FROM inventory_movements WHERE operation_id=op)<>2 THEN RAISE EXCEPTION 'INTAKE_IDEMPOTENCY'; END IF;
  IF (SELECT sum(remaining_qty) FROM inventory_lots WHERE space_id=s AND food_id=rice) IS DISTINCT FROM 350::numeric THEN RAISE EXCEPTION 'NORMALIZATION_350'; END IF;
  SELECT id INTO STRICT lot_a FROM inventory_lots WHERE space_id=s AND actual_expiry_on=v_today+2;
  SELECT id INTO STRICT lot_b FROM inventory_lots WHERE space_id=s AND actual_expiry_on=v_today+10;
  BEGIN
    PERFORM adjust_inventory(s,actor_b,lot_a,gen_random_uuid(),-1,'consume','synthetic outsider');
    RAISE EXCEPTION 'OUTSIDER_WRITE_SUCCEEDED';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  INSERT INTO recipes(space_id,created_by,name,visibility,source,validation_status,base_servings,cook_minutes)
    VALUES(s,actor_a,'Synthetic cloud QA rice','space','user','draft',2,20) RETURNING id INTO r;
  INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base) VALUES(r,rice,250);
  INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES(r,1,'Synthetic QA quantity only');
  UPDATE recipes SET validation_status='validated' WHERE id=r;
  INSERT INTO meal_plans(space_id,created_by,name,source,period_type,start_on,end_on,status)
    VALUES(s,actor_a,'Synthetic cloud QA week','manual','week',v_today,v_today+6,'active') RETURNING id INTO plan_id_v;
  INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings)
    VALUES(s,plan_id_v,r,v_today,'lunch',2) RETURNING id INTO meal1;
  INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings)
    VALUES(s,plan_id_v,r,v_today+1,'dinner',2) RETURNING id INTO meal2;
  IF NOT EXISTS(SELECT 1 FROM meal_shortages_summary(s,actor_a,v_today,v_today+6) WHERE food_id=rice AND shortage_qty=150) THEN RAISE EXCEPTION 'CUMULATIVE_SHORTAGE_150'; END IF;
  BEGIN
    PERFORM confirm_cooking(s,actor_a,meal1,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',351)),false);
    RAISE EXCEPTION 'OVERDRAW_SUCCEEDED';
  EXCEPTION WHEN SQLSTATE '23514' THEN IF SQLERRM NOT LIKE 'INSUFFICIENT_STOCK:%' THEN RAISE; END IF; END;
  IF (SELECT sum(remaining_qty) FROM inventory_lots WHERE space_id=s AND food_id=rice) IS DISTINCT FROM 350::numeric THEN RAISE EXCEPTION 'OVERDRAW_ROLLBACK'; END IF;
  key_v:=gen_random_uuid();
  op:=confirm_cooking(s,actor_a,meal1,key_v,1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',220)),false);
  repeat_op:=confirm_cooking(s,actor_a,meal1,key_v,1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',220)),false);
  IF repeat_op IS DISTINCT FROM op OR (SELECT remaining_qty FROM inventory_lots WHERE id=lot_a) IS DISTINCT FROM 0::numeric OR (SELECT remaining_qty FROM inventory_lots WHERE id=lot_b) IS DISTINCT FROM 130::numeric THEN RAISE EXCEPTION 'FEFO_220_OR_RETRY'; END IF;
  IF NOT EXISTS(SELECT 1 FROM meal_shortages_summary(s,actor_a,v_today,v_today+6) WHERE food_id=rice AND shortage_qty=120) THEN RAISE EXCEPTION 'REMAINING_SHORTAGE_120'; END IF;
  INSERT INTO shopping_lists(space_id,created_by,name) VALUES(s,actor_a,'Synthetic QA shopping') RETURNING id INTO list_v;
  INSERT INTO shopping_items(space_id,list_id,food_id,origin,needed_qty_base) VALUES(s,list_v,rice,'plan',120) RETURNING id INTO item_v;
  PERFORM set_shopping_checked(s,actor_a,item_v,true);
  IF (SELECT sum(remaining_qty) FROM inventory_lots WHERE space_id=s AND food_id=rice) IS DISTINCT FROM 130::numeric THEN RAISE EXCEPTION 'CHECKLIST_ALTERED_STOCK'; END IF;
  INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,actor_a,'purchase',gen_random_uuid()) RETURNING id INTO purchase_batch;
  INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,actual_expiry_on,state,shopping_item_id)
    VALUES(s,purchase_batch,1,rice,120,g,loc,v_today,v_today+15,'accepted',item_v);
  SELECT revision INTO STRICT rev FROM intake_batches WHERE id=purchase_batch;
  op:=confirm_intake(s,actor_a,purchase_batch,rev,false);
  repeat_op:=confirm_intake(s,actor_a,purchase_batch,rev,false);
  IF op IS DISTINCT FROM repeat_op OR (SELECT sum(remaining_qty) FROM inventory_lots WHERE space_id=s AND food_id=rice) IS DISTINCT FROM 250::numeric OR (SELECT imported_batch_id FROM shopping_items WHERE id=item_v) IS DISTINCT FROM purchase_batch THEN RAISE EXCEPTION 'PURCHASE_120_RETRY'; END IF;
  SELECT id INTO STRICT room FROM chat_rooms WHERE space_id=s;
  old_msg:=send_chat_message(room,actor_a,gen_random_uuid(),'Synthetic old chat');
  PERFORM pg_sleep(0.02); -- avoid equal timestamps on coarse clocks in local test emulators
  PERFORM issue_invitation(actor_a,s,repeat('a',64),clock_timestamp()+interval '5 minutes','member',actor_b,NULL);
  PERFORM accept_invitation(actor_b,repeat('a',64),NULL);
  new_msg:=send_chat_message(room,actor_a,gen_random_uuid(),'Synthetic new chat');
  IF can_read_chat_message(room,actor_b,old_msg) OR NOT can_read_chat_message(room,actor_b,new_msg) THEN RAISE EXCEPTION 'JOIN_CUTOFF'; END IF;
  con:=create_ai_conversation(s,actor_a,'Synthetic private AI');
  BEGIN
    PERFORM read_ai_messages(con,actor_b,20);
    RAISE EXCEPTION 'OTHER_USER_AI_READ_SUCCEEDED';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM revoke_member(actor_a,s,actor_b);
  IF can_read_chat_message(room,actor_b,new_msg) THEN RAISE EXCEPTION 'REVOKED_CHAT_READ'; END IF;
  -- Deferred owner/member FKs must be validated before rollback, not silently skipped.
  SET CONSTRAINTS ALL IMMEDIATE;
END $$;
ROLLBACK;
-- These should all be zero for the two test IDs. No actual user records are selected.
SELECT 'PASS' AS business_assertions, '16 synthetic checks completed' AS checks,
  (SELECT count(*) FROM auth.users WHERE id IN('9b7048b1-fbe9-4f87-9d6a-b57b57b3d90a','9b7048b1-fbe9-4f87-9d6a-b57b57b3d90b')) AS auth_fixture_rows,
  (SELECT count(*) FROM bep_nha.app_users WHERE auth_user_id IN('9b7048b1-fbe9-4f87-9d6a-b57b57b3d90a','9b7048b1-fbe9-4f87-9d6a-b57b57b3d90b')) AS app_fixture_rows,
  (SELECT count(*) FROM bep_nha.spaces WHERE name='Synthetic cloud QA family') AS family_fixture_rows;
