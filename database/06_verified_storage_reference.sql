-- Optional post-install reference data. Run only AFTER 05_cloud_smoke.sql (fresh-install smoke expects zero guidelines).
-- FoodSafety.gov source for refrigerated raw fresh poultry and fresh pork cuts at <= 4°C.
-- Conservative reminder markers use the lower end of the published ranges, not product expiry.
-- Never auto-apply without user confirming preparation state and storage conditions.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
INSERT INTO storage_guidelines(id,food_id,storage_type,preparation_state,duration_days,source_title,source_url,accessed_on,notes)
SELECT v.id::uuid,f.id,'refrigerated',v.prep,v.days,
 'FoodSafety.gov — Cold Food Storage Chart',
 'https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts',
 DATE '2026-12-27',v.notes
FROM (VALUES
 ('61000000-0000-4000-8000-000000000001','Thịt gà','Thịt gà tươi sống, ngăn mát ≤4°C',1,'Nguồn ghi 1–2 ngày đối với gia cầm tươi sống để lạnh. Dùng đầu khoảng làm mốc nhắc tham khảo. Không áp dụng cho thịt chín, rã đông sai cách, nhiệt độ không bảo đảm. Không thay thế hướng dẫn nhãn hoặc bảo đảm an toàn.'),
 ('61000000-0000-4000-8000-000000000002','Thịt heo','Thịt heo tươi sống dạng miếng (không xay), ngăn mát ≤4°C',3,'Nguồn ghi 3–5 ngày đối với miếng thịt heo tươi sống. Dùng đầu khoảng làm mốc nhắc tham khảo. Không áp dụng cho thịt xay, thịt chín, chế biến sẵn, nhiệt độ không bảo đảm. Không thay thế hướng dẫn nhãn hoặc bảo đảm an toàn.')
) v(id,food,prep,days,notes)
JOIN foods f ON f.name=v.food AND f.space_id IS NULL AND f.active
ON CONFLICT(id) DO NOTHING;
COMMIT;
