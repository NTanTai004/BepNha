-- SELECT ONLY: run in a freshly installed Supabase project after 01–04.
-- All rows should report PASS. No secrets, no inserts, no real-user data returned.
WITH measured(label,actual,expected) AS (
 VALUES
 ('PostgreSQL >= 15', (current_setting('server_version_num')::int>=150000)::text,'true'),
 ('Base tables', (SELECT count(*)::text FROM information_schema.tables WHERE table_schema='bep_nha' AND table_type='BASE TABLE'),'46'),
 ('Base columns', (SELECT count(*)::text FROM information_schema.columns c JOIN information_schema.tables t USING(table_schema,table_name)
      WHERE c.table_schema='bep_nha' AND t.table_type='BASE TABLE'),'351'),
 ('Foreign keys incl. Supabase Auth', (SELECT count(*)::text FROM information_schema.table_constraints
      WHERE constraint_schema='bep_nha' AND constraint_type='FOREIGN KEY'),'101'),
 ('RLS enabled tables', (SELECT count(*)::text FROM pg_tables WHERE schemaname='bep_nha' AND rowsecurity),'46'),
 ('Auth FK target', (SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='fk_app_user_supabase_auth'
      AND conrelid='bep_nha.app_users'::regclass AND confrelid='auth.users'::regclass)::text),'true'),
 ('Auth user id mandatory', (SELECT is_nullable FROM information_schema.columns
      WHERE table_schema='bep_nha' AND table_name='app_users' AND column_name='auth_user_id'),'NO'),
 ('Anonymous schema access', has_schema_privilege('anon','bep_nha','USAGE')::text,'false'),
 ('Authenticated schema access', has_schema_privilege('authenticated','bep_nha','USAGE')::text,'false'),
 ('Service API schema access', has_schema_privilege('service_role','bep_nha','USAGE')::text,'false'),
 ('Anonymous inventory SELECT', has_table_privilege('anon','bep_nha.inventory_lots','SELECT')::text,'false'),
 ('Client cooking RPC EXECUTE', has_function_privilege('authenticated',
      'bep_nha.confirm_cooking(uuid,uuid,uuid,uuid,integer,jsonb,boolean)','EXECUTE')::text,'false'),
 ('Backend stock UPDATE', has_table_privilege('bep_nha_backend','bep_nha.inventory_lots','UPDATE')::text,'false'),
 ('Backend raw group chat SELECT', has_table_privilege('bep_nha_backend','bep_nha.chat_messages','SELECT')::text,'false'),
 ('Backend cooking procedure EXECUTE', has_function_privilege('bep_nha_backend',
      'bep_nha.confirm_cooking(uuid,uuid,uuid,uuid,integer,jsonb,boolean)','EXECUTE')::text,'true'),
 ('Backend gated group history EXECUTE', has_function_privilege('bep_nha_backend',
      'bep_nha.read_chat_messages(uuid,uuid,timestamptz,uuid,integer)','EXECUTE')::text,'true'),
 ('Worker raw group chat SELECT',has_table_privilege('bep_nha_worker','bep_nha.chat_messages','SELECT')::text,'false'),
 ('Dormant NOLOGIN service roles', (SELECT count(*)::text FROM pg_roles
      WHERE rolname IN ('bep_nha_backend','bep_nha_worker') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls),'2'),
 ('Starter categories',(SELECT count(*)::text FROM bep_nha.categories),'9'),
 ('Starter units',(SELECT count(*)::text FROM bep_nha.units),'7'),
 ('Starter foods',(SELECT count(*)::text FROM bep_nha.foods WHERE space_id IS NULL),'18'),
 ('Validated starter recipes',(SELECT count(*)::text FROM bep_nha.recipes WHERE source='seed' AND validation_status='validated'),'3'),
 ('No unverified barcode data',(SELECT count(*)::text FROM bep_nha.barcode_products),'0'),
 ('No unsourced durations',(SELECT count(*)::text FROM bep_nha.storage_guidelines),'0'),
 ('No demo/other app accounts',(SELECT count(*)::text FROM bep_nha.app_users),'0'),
 ('No private spaces',(SELECT count(*)::text FROM bep_nha.spaces),'0'),
 ('No private inventory',(SELECT count(*)::text FROM bep_nha.inventory_lots),'0')
)
SELECT label,actual,expected,CASE WHEN actual=expected THEN 'PASS' ELSE 'CHECK' END AS status
FROM measured;
