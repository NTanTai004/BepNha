-- LOCAL TEST ONLY. Run after 01,02,04,90 (without Supabase overlay). Rolls back all test modifications.
-- Any unexpected value/error interrupts; every PASS is inserted only after assertion succeeds.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
CREATE TEMP TABLE test_results(test_no integer GENERATED ALWAYS AS IDENTITY, name text NOT NULL, result text NOT NULL);
CREATE FUNCTION pg_temp.ok(condition boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %',label; END IF;
  INSERT INTO test_results(name,result) VALUES(label,'PASS');
END $$;
DO $$
DECLARE
    s constant uuid:='20000000-0000-0000-0000-000000000001';
    s_out constant uuid:='20000000-0000-0000-0000-000000000002';
    owner_id constant uuid:='10000000-0000-0000-0000-000000000001';
    lan constant uuid:='10000000-0000-0000-0000-000000000002';
    viewer_id constant uuid:='10000000-0000-0000-0000-000000000003';
    minh constant uuid:='10000000-0000-0000-0000-000000000004';
    outsider constant uuid:='10000000-0000-0000-0000-000000000005';
    admin_id constant uuid:='10000000-0000-0000-0000-000000000006';
    plan constant uuid:='60000000-0000-0000-0000-000000000001';
    meal1 constant uuid:='61000000-0000-0000-0000-000000000001';
    meal2 constant uuid:='61000000-0000-0000-0000-000000000002';
    item constant uuid:='71000000-0000-0000-0000-000000000001';
    initial_batch constant uuid:='50000000-0000-0000-0000-000000000001';
    rice uuid; egg uuid; g uuid; kg uuid; count_unit uuid; category uuid;
    custom_missing constant uuid:='ffffffff-ffff-ffff-ffff-fffffffffff0';
    pantry constant uuid:='30000000-0000-0000-0000-000000000001';
    cooler constant uuid:='30000000-0000-0000-0000-000000000002';
    today date:=local_day(s);
    room uuid; lot_a uuid; lot_b uuid; lot_expired uuid; lot_fresh uuid; lot_reference uuid; lot_unknown uuid;
    op uuid; op_repeat uuid; op_purchase uuid; b uuid; p uuid; e1 uuid; e2 uuid; er uuid; msg0 uuid; msg1 uuid; msg2 uuid; msg3 uuid; reply_msg uuid; con uuid; nid uuid; subid uuid;
    ck uuid; j timestamptz; latest_join timestamptz; n integer; q numeric; before_operations bigint; before_moves bigint; rev integer; proc_errors boolean;
BEGIN
    SELECT id INTO STRICT rice FROM foods WHERE name='Gạo trắng';
    SELECT id INTO STRICT egg FROM foods WHERE name='Trứng gà';
    SELECT id INTO STRICT g FROM units WHERE symbol='g';
    SELECT id INTO STRICT kg FROM units WHERE symbol='kg';
    SELECT id INTO STRICT count_unit FROM units WHERE symbol='quả';
    SELECT category_id INTO category FROM foods WHERE id=rice;
    SELECT id INTO STRICT room FROM chat_rooms WHERE space_id=s;
    SELECT id INTO STRICT lot_a FROM inventory_lots WHERE intake_line_id='52000000-0000-0000-0000-000000000001';
    SELECT id INTO STRICT lot_b FROM inventory_lots WHERE intake_line_id='52000000-0000-0000-0000-000000000002';
    PERFORM pg_temp.ok((SELECT count(*)=46 FROM information_schema.tables WHERE table_schema='bep_nha' AND table_type='BASE TABLE'),'46 portable tables');
    PERFORM pg_temp.ok((SELECT count(*)=100 FROM information_schema.table_constraints WHERE constraint_schema='bep_nha' AND constraint_type='FOREIGN KEY'),'100 portable foreign keys');
    PERFORM pg_temp.ok((SELECT original_qty=200 FROM inventory_lots WHERE id=lot_a) AND
       (SELECT original_qty=150 FROM inventory_lots WHERE id=lot_b),'Unit normalization kg → g (200 + 150)');
    PERFORM pg_temp.ok((SELECT total_qty=350 FROM stock_summary WHERE space_id=s AND food_id=rice),'Initial rice stock 350g');
    PERFORM pg_temp.ok((SELECT required_qty=500 AND allocated_qty=350 AND shortage_qty=150
       FROM meal_shortages_summary(s,owner_id,today,today+6) WHERE food_id=rice),'Plan two meals: 500 needed, 350 stock, 150 shortage (no depletion)');
    SELECT count(*) INTO before_operations FROM stock_operations;
    SELECT count(*) INTO before_moves FROM inventory_movements;
    SELECT operation_id INTO op FROM intake_batches WHERE id=initial_batch;
    PERFORM pg_temp.ok(confirm_intake(s,owner_id,initial_batch,0)=op AND
      (SELECT count(*)=before_operations FROM stock_operations),'Intake confirmation retry returns original operation');

    BEGIN PERFORM meal_shortages(s,outsider,today,today+6);
      RAISE EXCEPTION 'ASSERT expected outsider rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SPACE_ACCESS_DENIED' THEN RAISE; END IF; END;
    BEGIN PERFORM meal_shortages(s,admin_id,today,today+6);
      RAISE EXCEPTION 'ASSERT expected admin rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SPACE_ACCESS_DENIED' THEN RAISE; END IF; END;
    BEGIN PERFORM adjust_inventory(s,viewer_id,lot_a,gen_random_uuid(),-1,'consume','test');
      RAISE EXCEPTION 'ASSERT expected viewer rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SPACE_ACCESS_DENIED' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok(true,'Outsider, global admin without membership, and viewer writes denied');

    BEGIN PERFORM confirm_cooking(s,owner_id,meal1,gen_random_uuid(),999,
            jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',220)));
      RAISE EXCEPTION 'ASSERT expected stale meal rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MEAL_STALE_OR_NOT_ACTIVE' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT total_qty=350 FROM stock_summary WHERE space_id=s AND food_id=rice),'Stale meal revision does not modify stock');
    BEGIN PERFORM confirm_cooking(s,owner_id,meal1,gen_random_uuid(),1,
          jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',-5)));
      RAISE EXCEPTION 'ASSERT expected negative rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ACTUAL_LINE_INVALID_OR_DUPLICATE' THEN RAISE; END IF; END;
    BEGIN PERFORM confirm_cooking(s,owner_id,meal1,gen_random_uuid(),1,
          jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',220),jsonb_build_object('food_id',rice,'used_qty_base',1)));
      RAISE EXCEPTION 'ASSERT expected duplicate rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'ACTUAL_LINE_INVALID_OR_DUPLICATE' THEN RAISE; END IF; END;
    BEGIN PERFORM confirm_cooking(s,owner_id,meal1,gen_random_uuid(),1,
          jsonb_build_array(jsonb_build_object('food_id',egg,'used_qty_base',0)));
      RAISE EXCEPTION 'ASSERT expected required ingredient missing';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REQUIRED_ACTUAL_LINE_MISSING' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok(true,'Negative, duplicate, and missing explicit actual lines rejected');

    INSERT INTO foods(id,space_id,created_by,category_id,base_unit_id,name)
      VALUES(custom_missing,s,owner_id,category,g,'Thực phẩm giả lập chưa có tồn');
    BEGIN PERFORM confirm_cooking(s,owner_id,meal1,gen_random_uuid(),1,
          jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',100),
                            jsonb_build_object('food_id',custom_missing,'used_qty_base',10)));
      RAISE EXCEPTION 'ASSERT expected shortage rollback';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'INSUFFICIENT_STOCK:%' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT total_qty=350 FROM stock_summary WHERE space_id=s AND food_id=rice) AND
       (SELECT status='planned' FROM meal_entries WHERE id=meal1) AND
       (SELECT count(*)=before_operations FROM stock_operations) AND
       (SELECT count(*)=before_moves FROM inventory_movements),'Multi-ingredient insufficient stock rolls back earlier lot deductions and operation');

    ck:=gen_random_uuid();
    op:=confirm_cooking(s,lan,meal1,ck,1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',220,'is_estimated',false)));
    PERFORM pg_temp.ok((SELECT remaining_qty=0 FROM inventory_lots WHERE id=lot_a) AND
      (SELECT remaining_qty=130 FROM inventory_lots WHERE id=lot_b) AND
      (SELECT status='cooked' FROM meal_entries WHERE id=meal1),'FEFO real quantity 220 → A 0g, B 130g; meal cooked');
    PERFORM pg_temp.ok((SELECT array_agg(delta_qty ORDER BY delta_qty)=ARRAY[-200::numeric,-20::numeric] FROM inventory_movements WHERE operation_id=op),'Immutable FEFO movements -200g and -20g');
    op_repeat:=confirm_cooking(s,owner_id,meal1,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',250)));
    PERFORM pg_temp.ok(op_repeat=op AND (SELECT total_qty=130 FROM stock_summary WHERE space_id=s AND food_id=rice),'Meal retry even new request key returns same operation; no double deduction');
    PERFORM pg_temp.ok((SELECT required_qty=250 AND allocated_qty=130 AND shortage_qty=120
       FROM meal_shortages_summary(s,owner_id,today,today+6) WHERE food_id=rice),'Remaining meal needs 250g, shortage recalculated to 120g');

    UPDATE shopping_items SET needed_qty_base=120 WHERE id=item;
    PERFORM set_shopping_checked(s,lan,item,true);
    PERFORM pg_temp.ok((SELECT checked_at IS NOT NULL AND imported_batch_id IS NULL FROM shopping_items WHERE id=item) AND
      (SELECT total_qty=130 FROM stock_summary WHERE space_id=s AND food_id=rice),'Checklist tick alone does not change inventory');

    INSERT INTO intake_batches(space_id,created_by,method,request_key,source_fingerprint) VALUES(s,owner_id,'purchase',gen_random_uuid(),'demo-purchase-120') RETURNING id INTO b;
    INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,actual_expiry_on,
       state,shopping_item_id,total_price,currency)
      VALUES(s,b,1,rice,120,g,pantry,today,today+15,'accepted',item,6000,'VND');
    SELECT revision INTO rev FROM intake_batches WHERE id=b;
    op_purchase:=confirm_intake(s,owner_id,b,rev);
    PERFORM pg_temp.ok((SELECT total_qty=250 FROM stock_summary WHERE space_id=s AND food_id=rice) AND
      (SELECT imported_batch_id=b FROM shopping_items WHERE id=item) AND
      (SELECT shortage_qty=0 FROM meal_shortages_summary(s,owner_id,today,today+6) WHERE food_id=rice),'Confirm purchase 120g once, stock 250g, no remaining shortage');
    PERFORM pg_temp.ok(confirm_intake(s,owner_id,b,rev)=op_purchase,'Purchase retry returns same stock operation');
    INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,owner_id,'receipt',gen_random_uuid()) RETURNING id INTO p;
    INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,state,shopping_item_id)
      VALUES(s,p,1,rice,120,g,pantry,today,'accepted',item);
    SELECT revision INTO rev FROM intake_batches WHERE id=p;
    BEGIN PERFORM confirm_intake(s,owner_id,p,rev,true);
      RAISE EXCEPTION 'ASSERT expected duplicate purchase rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SHOPPING_ITEM_ALREADY_IMPORTED' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT total_qty=250 FROM stock_summary WHERE space_id=s AND food_id=rice),'Receipt explicitly linked to previously imported shopping item is rejected');

    INSERT INTO intake_batches(space_id,created_by,method,request_key,source_fingerprint) VALUES(s,owner_id,'receipt',gen_random_uuid(),'demo-purchase-120') RETURNING id INTO p;
    INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,state)
      VALUES(s,p,1,rice,120,g,pantry,today,'accepted');
    SELECT revision INTO rev FROM intake_batches WHERE id=p;
    BEGIN PERFORM confirm_intake(s,owner_id,p,rev,false);
      RAISE EXCEPTION 'ASSERT expected same-source review';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'POSSIBLE_DUPLICATE_SOURCE_REVIEW_REQUIRED' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT status='draft' FROM intake_batches WHERE id=p),'Duplicate fingerprint requires explicit review; no automatic merge');

    op:=confirm_cooking(s,owner_id,meal2,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',rice,'used_qty_base',250)));
    PERFORM pg_temp.ok((SELECT sum(remaining_qty)=0 FROM inventory_lots WHERE space_id=s AND food_id=rice) AND
      NOT EXISTS(SELECT 1 FROM meal_shortages(s,owner_id,today,today+6)),'Second meal consumes remaining 250g; zero stock, no pending shortage');

    -- Intake validation and immutable ledger; invalid second row must rollback first.
    INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,lan,'receipt',gen_random_uuid()) RETURNING id INTO b;
    INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,state)
      VALUES(s,b,1,rice,1,kg,pantry,today,'accepted'),(s,b,2,egg,200,g,cooler,today,'accepted');
    SELECT revision INTO rev FROM intake_batches WHERE id=b;
    BEGIN PERFORM confirm_intake(s,lan,b,rev);
      RAISE EXCEPTION 'ASSERT expected unit incompatibility';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INCOMPATIBLE_UNITS' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT sum(remaining_qty)=0 FROM inventory_lots WHERE space_id=s AND food_id=rice) AND
      (SELECT status='draft' FROM intake_batches WHERE id=b),'Intake invalid count↔mass unit rolls back all rows');

    INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,lan,'photo',gen_random_uuid()) RETURNING id INTO b;
    INSERT INTO intake_lines(space_id,batch_id,line_no,raw_name,state) VALUES(s,b,1,'Không nhận diện','needs_review');
    SELECT revision INTO rev FROM intake_batches WHERE id=b;
    BEGIN PERFORM confirm_intake(s,lan,b,rev);
      RAISE EXCEPTION 'ASSERT expected review requirement';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INTAKE_REVIEW_REQUIRED' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT status='draft' FROM intake_batches WHERE id=b),'Unreadable OCR/photo remains draft; no auto inventory write');

    BEGIN INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,location_id,state)
       VALUES(s,b,2,rice,'30000000-0000-0000-0000-000000000004','needs_review');
      RAISE EXCEPTION 'ASSERT expected cross-space FK rejection';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    PERFORM pg_temp.ok(true,'Cross-space intake location FK rejected');
    BEGIN UPDATE inventory_movements SET delta_qty=1 WHERE lot_id=lot_a;
      RAISE EXCEPTION 'ASSERT expected immutable ledger';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'IMMUTABLE_HISTORY' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok(true,'Immutable inventory ledger cannot be edited');

    -- Eligibility demonstration: real expiry vs reference, unknown and estimated stock.
    INSERT INTO intake_batches(space_id,created_by,method,request_key) VALUES(s,lan,'manual',gen_random_uuid()) RETURNING id INTO b;
    INSERT INTO intake_lines(space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,acquired_on,actual_expiry_on,
        reference_use_by_on,reference_note,is_estimated,state)
      VALUES
      (s,b,1,egg,2,count_unit,cooler,today-3,today-1,NULL,NULL,false,'accepted'),
      (s,b,2,egg,3,count_unit,cooler,today,today+1,NULL,NULL,false,'accepted'),
      (s,b,3,egg,4,count_unit,cooler,today-3,NULL,today-1,'MỐC GIẢ LẬP KIỂM THỬ (không phải khuyến cáo an toàn)',false,'accepted'),
      (s,b,4,egg,5,count_unit,cooler,today,NULL,NULL,NULL,true,'accepted');
    SELECT revision INTO rev FROM intake_batches WHERE id=b;
    PERFORM confirm_intake(s,lan,b,rev);
    SELECT l.id INTO lot_expired FROM inventory_lots l JOIN intake_lines i ON i.id=l.intake_line_id WHERE i.batch_id=b AND i.line_no=1;
    SELECT l.id INTO lot_fresh FROM inventory_lots l JOIN intake_lines i ON i.id=l.intake_line_id WHERE i.batch_id=b AND i.line_no=2;
    SELECT l.id INTO lot_reference FROM inventory_lots l JOIN intake_lines i ON i.id=l.intake_line_id WHERE i.batch_id=b AND i.line_no=3;
    SELECT l.id INTO lot_unknown FROM inventory_lots l JOIN intake_lines i ON i.id=l.intake_line_id WHERE i.batch_id=b AND i.line_no=4;
    PERFORM pg_temp.ok((SELECT total_qty=14 AND available_qty=8 AND actual_expired_qty=2 AND reference_overdue_qty=4
      AND unknown_date_qty=5 AND estimated_available_qty=5 FROM stock_summary WHERE space_id=s AND food_id=egg),
      'Expiry/reference/unknown/estimated quantities displayed separately');
    BEGIN PERFORM adjust_inventory(s,owner_id,lot_expired,gen_random_uuid(),-1,'consume','Expired consumption attempt',false,true);
      RAISE EXCEPTION 'ASSERT expected actual expiry rejection';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LOT_NOT_ELIGIBLE_FOR_CONSUMPTION' THEN RAISE; END IF; END;
    PERFORM adjust_inventory(s,owner_id,lot_expired,gen_random_uuid(),-1,'discard','Test waste',false,false);
    PERFORM pg_temp.ok((SELECT remaining_qty=1 FROM inventory_lots WHERE id=lot_expired),'Actual expired lot cannot be consumed even with reference override; discard allowed');

    INSERT INTO recipes(name,visibility,source,base_servings,cook_minutes) VALUES('Trứng test','public','seed',1,10) RETURNING id INTO er;
    INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base) VALUES(er,egg,8);
    INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES(er,1,'Mẫu kiểm thử');
    UPDATE recipes SET validation_status='validated' WHERE id=er;
    INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings) VALUES(s,plan,er,today+2,'lunch',1) RETURNING id INTO e1;
    PERFORM pg_temp.ok((SELECT required_qty=8 AND allocated_qty=5 AND shortage_qty=3 AND estimated_allocated_qty=5
      FROM meal_shortages(s,owner_id,today,today+6) ms WHERE ms.meal_entry_id=e1),'Future meal forecast excludes lot expiring before that date');
    -- Actual cook early today consumes fresh 3 then unknown estimated 5; no reference overdue by default.
    op:=confirm_cooking(s,owner_id,e1,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',egg,'used_qty_base',8)));
    PERFORM pg_temp.ok((SELECT remaining_qty=0 FROM inventory_lots WHERE id=lot_fresh) AND
       (SELECT remaining_qty=0 FROM inventory_lots WHERE id=lot_unknown) AND
       (SELECT remaining_qty=4 FROM inventory_lots WHERE id=lot_reference) AND
       (SELECT count(*)=1 FROM inventory_movements WHERE operation_id=op AND is_estimated),
       'Actual cook FEFO: future-date real lot then unknown estimated lot; past reference excluded');
    INSERT INTO meal_entries(space_id,plan_id,recipe_id,meal_on,slot,servings) VALUES(s,plan,er,today+3,'lunch',1) RETURNING id INTO e2;
    BEGIN PERFORM confirm_cooking(s,owner_id,e2,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',egg,'used_qty_base',1)),false);
      RAISE EXCEPTION 'ASSERT expected default shortage';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'INSUFFICIENT_STOCK:%' THEN RAISE; END IF; END;
    PERFORM confirm_cooking(s,owner_id,e2,gen_random_uuid(),1,jsonb_build_array(jsonb_build_object('food_id',egg,'used_qty_base',1)),true);
    PERFORM pg_temp.ok((SELECT remaining_qty=3 FROM inventory_lots WHERE id=lot_reference) AND
       (SELECT remaining_qty=1 FROM inventory_lots WHERE id=lot_expired),'Past reference only eligible after explicit acknowledgement; past actual date still excluded');

    ck:=gen_random_uuid();
    op:=adjust_inventory(s,lan,lot_reference,ck,2,'adjust','Counted quantity correction',true,false);
    op_repeat:=adjust_inventory(s,lan,lot_reference,ck,2,'adjust','Counted quantity correction',true,false);
    PERFORM pg_temp.ok(op_repeat=op AND (SELECT sum(delta_qty)=2 FROM inventory_movements WHERE operation_id=op), 'Positive adjustment creates separate lot, retries idempotent');
    BEGIN PERFORM adjust_inventory(s,lan,lot_reference,ck,1,'adjust','Counted quantity correction',true,false);
      RAISE EXCEPTION 'ASSERT expected idempotency conflict';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'IDEMPOTENCY_KEY_CONFLICT' THEN RAISE; END IF; END;
    BEGIN PERFORM adjust_inventory(s,lan,lot_reference,gen_random_uuid(),-999,'discard','Too much');
      RAISE EXCEPTION 'ASSERT expected non-negative guard';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'INSUFFICIENT_STOCK' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT remaining_qty=3 FROM inventory_lots WHERE id=lot_reference),'Reused key different payload and overdraw rejected');

    -- Independent widget personalization.
    UPDATE user_widget_settings SET visible=false WHERE user_id=owner_id AND widget_code='pantry';
    PERFORM pg_temp.ok((SELECT visible FROM user_widget_settings WHERE user_id=lan AND widget_code='pantry'),'Widget personalization isolated per user');

    -- Group chat privacy: join cutoff, replies/pins/attachments/share/reactions, revoke/rejoin.
    ck:=gen_random_uuid();
    msg0:=send_chat_message(room,owner_id,ck,'Trước khi Minh tham gia',NULL,
      jsonb_build_object('object_key','private/demo-only.jpg','mime_type','image/jpeg','bytes',2048),
      jsonb_build_object('recipe_id','40000000-0000-4000-8000-000000000001','snapshot',jsonb_build_object('title','Cơm gà')));
    PERFORM set_chat_pin(room,owner_id,msg0,true);
    PERFORM set_chat_reaction(room,lan,msg0,'👍',true);
    PERFORM pg_temp.ok(send_chat_message(room,owner_id,ck,'Retry ignored')=msg0,'Chat retry deduplicated by room, sender, client key');
    PERFORM issue_invitation(owner_id,s,repeat('a',64),clock_timestamp()+interval '1 hour','member',minh,NULL);
    PERFORM accept_invitation(minh,repeat('a',64),NULL);
    SELECT joined_at INTO latest_join FROM space_members WHERE space_id=s AND user_id=minh;
    PERFORM pg_temp.ok((SELECT sent_at<latest_join FROM chat_messages WHERE id=msg0) AND
        NOT EXISTS(SELECT 1 FROM read_chat_messages(room,minh)) AND NOT EXISTS(SELECT 1 FROM read_chat_pins(room,minh)) AND
        NOT can_read_chat_message(room,minh,msg0) AND
        NOT EXISTS(SELECT 1 FROM eligible_chat_recipients(room,msg0) e WHERE e.user_id=minh),
        'New member sees no earlier messages, pins or recipient metadata');
    BEGIN PERFORM read_chat_attachments(room,minh,msg0); RAISE EXCEPTION 'ASSERT expected hidden attachment';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CHAT_TARGET_NOT_VISIBLE' THEN RAISE; END IF; END;
    BEGIN PERFORM read_chat_reactions(room,minh,msg0); RAISE EXCEPTION 'ASSERT expected hidden reaction';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CHAT_TARGET_NOT_VISIBLE' THEN RAISE; END IF; END;
    BEGIN PERFORM read_chat_share(room,minh,msg0); RAISE EXCEPTION 'ASSERT expected hidden share';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CHAT_TARGET_NOT_VISIBLE' THEN RAISE; END IF; END;
    BEGIN PERFORM send_chat_message(room,minh,gen_random_uuid(),'Hidden reply',msg0); RAISE EXCEPTION 'ASSERT expected hidden reply';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'CHAT_TARGET_NOT_VISIBLE' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok(true,'Old attachment/reaction/share/reply target inaccessible');

    msg1:=send_chat_message(room,owner_id,gen_random_uuid(),'Sau khi Minh tham gia',msg0,NULL,
      jsonb_build_object('shopping_list_id','70000000-0000-0000-0000-000000000001'));
    PERFORM pg_temp.ok((SELECT count(*)=1 FROM read_chat_messages(room,minh)) AND
      (SELECT reply_to_id IS NULL FROM read_chat_messages(room,minh) WHERE id=msg1) AND
      (SELECT shopping_list_id='70000000-0000-0000-0000-000000000001'::uuid FROM read_chat_share(room,minh,msg1)),
      'Visible reply is sanitized when parent predates membership; visible share works');
    reply_msg:=send_chat_message(room,minh,gen_random_uuid(),'Mình đã thấy',msg1);
    PERFORM set_chat_reaction(room,minh,msg1,'👍',true);
    PERFORM mark_chat_read(room,minh,msg1);
    PERFORM pg_temp.ok(chat_unread_count(room,minh)=0 AND
      (SELECT count(*)=1 FROM read_chat_reactions(room,minh,msg1)),'New member may reply/react/read visible messages');
    BEGIN PERFORM send_chat_message(room,viewer_id,gen_random_uuid(),'Viewer cannot send');
      RAISE EXCEPTION 'ASSERT expected viewer chat denial';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SPACE_ACCESS_DENIED' THEN RAISE; END IF; END;

    INSERT INTO notification_preferences(user_id,kind,push_enabled) VALUES(minh,'chat',true);
    INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth_secret)
      VALUES(minh,'https://example.invalid/test-only','fake-test-key','fake-test-auth') RETURNING id INTO subid;
    INSERT INTO notifications(user_id,space_id,kind,dedupe_key,title,chat_room_id,chat_message_id,push_state)
      VALUES(minh,s,'chat','fake-chat-1','Tin nhắn mới',room,msg1,'pending') RETURNING id INTO nid;
    PERFORM pg_temp.ok(may_deliver_notification(nid,subid),'Chat push eligible for active member with push enabled');
    PERFORM set_chat_mute(room,minh,true,NULL);
    PERFORM pg_temp.ok(NOT may_deliver_notification(nid,subid),'Mute suppresses chat push');
    PERFORM set_chat_mute(room,minh,false,NULL);
    PERFORM revoke_member(owner_id,s,minh);
    BEGIN PERFORM read_chat_messages(room,minh); RAISE EXCEPTION 'ASSERT expected revoked history denial';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'SPACE_ACCESS_DENIED' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok(NOT can_read_chat_message(room,minh,msg1) AND NOT may_deliver_notification(nid,subid) AND
      NOT EXISTS(SELECT 1 FROM read_notifications(minh) n WHERE n.id=nid),'Revoked member loses stored history, message attachment and queued push access');

    msg2:=send_chat_message(room,owner_id,gen_random_uuid(),'Trong lúc Minh bị thu hồi');
    PERFORM set_chat_pin(room,owner_id,msg1,true);
    PERFORM issue_invitation(owner_id,s,repeat('b',64),clock_timestamp()+interval '1 hour','member',minh,NULL);
    PERFORM accept_invitation(minh,repeat('b',64),NULL);
    SELECT joined_at INTO j FROM space_members WHERE space_id=s AND user_id=minh;
    PERFORM pg_temp.ok(j>latest_join AND NOT EXISTS(SELECT 1 FROM read_chat_messages(room,minh)) AND
      NOT EXISTS(SELECT 1 FROM read_chat_pins(room,minh)) AND
      NOT EXISTS(SELECT 1 FROM read_notifications(minh) n WHERE n.id=nid) AND
      NOT may_deliver_notification(nid,subid),'Rejoin resets cutoff, old messages/pins/queued notifications inaccessible');
    msg3:=send_chat_message(room,owner_id,gen_random_uuid(),'Sau khi Minh quay lại',msg2);
    PERFORM pg_temp.ok((SELECT id=msg3 AND reply_to_id IS NULL FROM read_chat_messages(room,minh)) AND chat_unread_count(room,minh)=1,
      'Only new post-rejoin message visible, old reply parent hidden, unread count reset');
    PERFORM set_chat_pin(room,minh,msg3,true);
    PERFORM mark_chat_read(room,minh,msg3);
    PERFORM pg_temp.ok(chat_unread_count(room,minh)=0 AND (SELECT count(*)=1 FROM read_chat_pins(room,minh)), 'Post-rejoin pin and read cursor work');

    -- AI conversations private even among household members.
    con:=create_ai_conversation(s,owner_id,'Thử trợ lý riêng');
    PERFORM append_ai_message(con,owner_id,'user','Test riêng',gen_random_uuid(),NULL);
    BEGIN PERFORM read_ai_messages(con,lan); RAISE EXCEPTION 'ASSERT expected private AI denial';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AI_CONVERSATION_NOT_FOUND' THEN RAISE; END IF; END;
    PERFORM pg_temp.ok((SELECT count(*)=1 FROM read_ai_messages(con,owner_id)),'Private AI history not readable by another household member');

    -- Ledger/stock reconciliation from signed entries.
    PERFORM pg_temp.ok(NOT EXISTS(SELECT 1 FROM inventory_lots l LEFT JOIN (
       SELECT lot_id,sum(delta_qty) delta FROM inventory_movements GROUP BY lot_id
    ) m ON l.id=m.lot_id WHERE l.remaining_qty IS DISTINCT FROM coalesce(m.delta,0)),
      'All lot balances reconcile to immutable signed movements');
END $$;
SELECT * FROM test_results ORDER BY test_no;
ROLLBACK;
