-- Bếp Nhà v0.5 — optional safe initial reference data (no accounts, no private data).
-- Fresh schema only. Recipes are example structured content, not nutrition/safety certification.
-- No fake barcode or food-storage duration/source; those catalogs start empty pending verified sources.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;

INSERT INTO categories(name) VALUES
 ('Rau củ'),('Trái cây'),('Thịt và cá'),('Trứng và sữa'),('Ngũ cốc và đồ khô'),
 ('Gia vị'),('Đồ uống'),('Thực phẩm đông lạnh'),('Khác');
INSERT INTO units(symbol,dimension,factor_to_base) VALUES
 ('g','mass',1),('kg','mass',1000),('mg','mass',0.001),
 ('ml','volume',1),('l','volume',1000),
 ('cái','count',1),('quả','count',1);

INSERT INTO foods(category_id,base_unit_id,name)
SELECT c.id,u.id,v.food_name
FROM (VALUES
 ('Gạo trắng','Ngũ cốc và đồ khô','g'),('Thịt gà','Thịt và cá','g'),
 ('Thịt heo','Thịt và cá','g'),('Cá','Thịt và cá','g'),
 ('Cà rốt','Rau củ','g'),('Cà chua','Rau củ','g'),('Rau cải','Rau củ','g'),
 ('Hành lá','Rau củ','g'),('Hành tây','Rau củ','g'),('Tỏi','Gia vị','g'),
 ('Trứng gà','Trứng và sữa','quả'),('Sữa tươi','Trứng và sữa','ml'),
 ('Dầu ăn','Gia vị','ml'),('Muối','Gia vị','g'),('Nước mắm','Gia vị','ml'),
 ('Đường','Gia vị','g'),('Nước','Đồ uống','ml'),('Chuối','Trái cây','quả')
) AS v(food_name,category_name,unit_symbol)
JOIN categories c ON c.name=v.category_name JOIN units u ON u.symbol=v.unit_symbol;

INSERT INTO food_aliases(food_id,alias)
SELECT f.id,v.alias FROM (VALUES
 ('Gạo trắng','Gạo'),('Trứng gà','Trứng'),('Thịt heo','Thịt lợn'),
 ('Thịt gà','Gà'),('Rau cải','Cải xanh'),('Sữa tươi','Sữa'),('Cà rốt','Carrot')
) AS v(food_name,alias) JOIN foods f ON f.name=v.food_name AND f.space_id IS NULL;

INSERT INTO recipes(id,name,visibility,source,validation_status,base_servings,cook_minutes) VALUES
 ('40000000-0000-4000-8000-000000000001','Cơm gà rau củ','public','seed','draft',2,35),
 ('40000000-0000-4000-8000-000000000002','Canh rau củ','public','seed','draft',2,20),
 ('40000000-0000-4000-8000-000000000003','Trứng sốt cà chua','public','seed','draft',2,15);

INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base,optional)
SELECT v.recipe_id::uuid,f.id,v.qty,v.optional
FROM (VALUES
 ('40000000-0000-4000-8000-000000000001','Gạo trắng',250::numeric,false),
 ('40000000-0000-4000-8000-000000000001','Thịt gà',200,false),
 ('40000000-0000-4000-8000-000000000001','Cà rốt',100,false),
 ('40000000-0000-4000-8000-000000000001','Rau cải',100,false),
 ('40000000-0000-4000-8000-000000000001','Dầu ăn',10,true),
 ('40000000-0000-4000-8000-000000000002','Cà rốt',100,false),
 ('40000000-0000-4000-8000-000000000002','Rau cải',150,false),
 ('40000000-0000-4000-8000-000000000002','Muối',2,true),
 ('40000000-0000-4000-8000-000000000003','Trứng gà',4,false),
 ('40000000-0000-4000-8000-000000000003','Cà chua',250,false),
 ('40000000-0000-4000-8000-000000000003','Dầu ăn',10,true)
) AS v(recipe_id,food_name,qty,optional) JOIN foods f ON f.name=v.food_name AND f.space_id IS NULL;

INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES
 ('40000000-0000-4000-8000-000000000001',1,'Vo gạo, nấu cơm theo cách phù hợp.'),
 ('40000000-0000-4000-8000-000000000001',2,'Sơ chế riêng thịt gà và rau củ; nấu thịt chín hoàn toàn.'),
 ('40000000-0000-4000-8000-000000000001',3,'Chế biến rau củ, trình bày cùng cơm và thịt gà.'),
 ('40000000-0000-4000-8000-000000000002',1,'Rửa và cắt nhỏ rau củ.'),
 ('40000000-0000-4000-8000-000000000002',2,'Nấu rau củ cùng nước cho chín, nêm theo khẩu vị.'),
 ('40000000-0000-4000-8000-000000000003',1,'Rửa cà chua, cắt nhỏ; đánh trứng.'),
 ('40000000-0000-4000-8000-000000000003',2,'Nấu cà chua cùng trứng đến khi chín hoàn toàn; nêm theo khẩu vị.');

-- Validated here means data completeness/structure, not guaranteed nutrition/allergy safety.
UPDATE recipes SET validation_status='validated'
 WHERE id IN ('40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003');
COMMIT;
