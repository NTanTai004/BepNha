-- LOCAL DEMO ONLY: after 01,02,04 on a disposable DB; DO NOT run after 03_supabase.sql.
-- Fictional identities, no auth credentials, no real data. Relative dates make tests repeatable.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
INSERT INTO app_users(id,display_name,role) VALUES
 ('10000000-0000-0000-0000-000000000001','Tài (mẫu)','user'),
 ('10000000-0000-0000-0000-000000000002','Lan (mẫu)','user'),
 ('10000000-0000-0000-0000-000000000003','Người xem (mẫu)','user'),
 ('10000000-0000-0000-0000-000000000004','Minh (mẫu)','user'),
 ('10000000-0000-0000-0000-000000000005','Người ngoài (mẫu)','user'),
 ('10000000-0000-0000-0000-000000000006','Quản trị (mẫu)','admin');
INSERT INTO user_preferences(user_id) SELECT id FROM app_users;
INSERT INTO spaces(id,owner_id,kind,name) VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','household','Bếp nhà mẫu'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000005','personal','Kho người ngoài mẫu');
INSERT INTO space_members(space_id,user_id,role,joined_at) VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner',clock_timestamp()-interval '1 day'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','member',clock_timestamp()-interval '1 day'),
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003','viewer',clock_timestamp()-interval '1 day'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000005','owner',clock_timestamp()-interval '1 day');
INSERT INTO storage_locations(id,space_id,name,storage_type) VALUES
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Tủ thực phẩm','pantry'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Ngăn mát','refrigerated'),
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','Ngăn đông','frozen'),
 ('30000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000002','Tủ ngoài','pantry');

INSERT INTO user_widget_settings(user_id,widget_code,position,visible) VALUES
 ('10000000-0000-0000-0000-000000000001','today',0,true),
 ('10000000-0000-0000-0000-000000000001','pantry',1,true),
 ('10000000-0000-0000-0000-000000000002','pantry',0,true),
 ('10000000-0000-0000-0000-000000000002','today',1,false);

DO $$
DECLARE
    v_space constant uuid:='20000000-0000-0000-0000-000000000001';
    v_owner constant uuid:='10000000-0000-0000-0000-000000000001';
    v_lan constant uuid:='10000000-0000-0000-0000-000000000002';
    v_rice uuid; v_kg uuid; v_today date:=local_day(v_space); v_revision integer;
    v_batch constant uuid:='50000000-0000-0000-0000-000000000001';
    v_plan constant uuid:='60000000-0000-0000-0000-000000000001';
    v_meal1 constant uuid:='61000000-0000-0000-0000-000000000001';
    v_meal2 constant uuid:='61000000-0000-0000-0000-000000000002';
    v_recipe constant uuid:='40000000-0000-0000-0000-000000000900';
    v_list constant uuid:='70000000-0000-0000-0000-000000000001';
    v_item constant uuid:='71000000-0000-0000-0000-000000000001';
BEGIN
    SELECT id INTO STRICT v_rice FROM foods WHERE name='Gạo trắng' AND space_id IS NULL;
    SELECT id INTO STRICT v_kg FROM units WHERE symbol='kg';
    INSERT INTO intake_batches(id,space_id,created_by,method,request_key)
      VALUES(v_batch,v_space,v_owner,'manual','51000000-0000-0000-0000-000000000001');
    -- 0.2kg + 0.15kg -> 200g + 150g. Dates fictional for FEFO demonstration only.
    INSERT INTO intake_lines(id,space_id,batch_id,line_no,food_id,quantity_input,input_unit_id,location_id,
       acquired_on,actual_expiry_on,state,total_price,currency)
      VALUES
      ('52000000-0000-0000-0000-000000000001',v_space,v_batch,1,v_rice,0.2,v_kg,
       '30000000-0000-0000-0000-000000000001',v_today-1,v_today+2,'accepted',10000,'VND'),
      ('52000000-0000-0000-0000-000000000002',v_space,v_batch,2,v_rice,0.15,v_kg,
       '30000000-0000-0000-0000-000000000001',v_today,v_today+10,'accepted',7500,'VND');
    SELECT revision INTO v_revision FROM intake_batches WHERE id=v_batch;
    PERFORM confirm_intake(v_space,v_owner,v_batch,v_revision);

    INSERT INTO recipes(id,name,visibility,source,validation_status,base_servings,cook_minutes)
      VALUES(v_recipe,'Cơm trắng – dữ liệu kiểm thử','public','seed','draft',2,20);
    INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base) VALUES(v_recipe,v_rice,250);
    INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES(v_recipe,1,'Bước mẫu dành cho kiểm thử số lượng.');
    UPDATE recipes SET validation_status='validated' WHERE id=v_recipe;
    INSERT INTO meal_plans(id,space_id,created_by,name,source,period_type,start_on,end_on,status)
      VALUES(v_plan,v_space,v_owner,'Tuần kiểm thử','manual','week',v_today,v_today+6,'active');
    INSERT INTO meal_entries(id,space_id,plan_id,recipe_id,meal_on,slot,servings)
      VALUES(v_meal1,v_space,v_plan,v_recipe,v_today+1,'dinner',2),
            (v_meal2,v_space,v_plan,v_recipe,v_today+2,'dinner',2);
    INSERT INTO meal_diners(space_id,meal_entry_id,user_id) VALUES
      (v_space,v_meal1,v_owner),(v_space,v_meal1,v_lan),(v_space,v_meal2,v_owner),(v_space,v_meal2,v_lan);
    INSERT INTO shopping_lists(id,space_id,created_by,name) VALUES(v_list,v_space,v_owner,'Mua phần thiếu mẫu');
    INSERT INTO shopping_items(id,space_id,list_id,food_id,origin,needed_qty_base)
      VALUES(v_item,v_space,v_list,v_rice,'plan',150);
    INSERT INTO shopping_item_meals(space_id,shopping_item_id,meal_entry_id,linked_qty_base)
      VALUES(v_space,v_item,v_meal2,150);

    INSERT INTO stock_thresholds(space_id,food_id,min_qty_base) VALUES(v_space,v_rice,100);
END $$;
COMMIT;
