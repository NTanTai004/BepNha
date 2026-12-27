-- Run as migration owner after creating role-based runtime login credentials privately.
-- SELECT only; no passwords, real-user rows, or login tokens.
WITH roles AS (
 SELECT rolname AS role_name,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolconnlimit
 FROM pg_roles WHERE rolname IN('bep_nha_application','bep_nha_push_worker')
),checks AS (
 SELECT role_name,x.label,x.pass FROM roles CROSS JOIN LATERAL (VALUES
 ('Login permitted',rolcanlogin),
 ('Inherited role privileges',rolinherit),
 ('Not privileged or RLS bypass',NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls),
 ('Connection limit 4',rolconnlimit=4),
 ('Correct parent role inherited',pg_has_role(role_name,CASE WHEN role_name='bep_nha_application' THEN 'bep_nha_backend' ELSE 'bep_nha_worker' END,'USAGE')),
 ('Schema accessible',has_schema_privilege(role_name,'bep_nha','USAGE')),
 ('Stock read permitted',has_table_privilege(role_name,'bep_nha.inventory_lots','SELECT')),
 ('No raw stock writes',NOT has_table_privilege(role_name,'bep_nha.inventory_lots','INSERT,UPDATE,DELETE')),
 ('No raw chat read',NOT has_table_privilege(role_name,'bep_nha.chat_messages','SELECT')),
 ('No raw Auth read',NOT has_table_privilege(role_name,'auth.users','SELECT')),
 ('No postgres admin role',NOT pg_has_role(role_name,'postgres','USAGE')),
 ('Intake execute only application',has_function_privilege(role_name,'bep_nha.confirm_intake(uuid,uuid,uuid,integer,boolean)','EXECUTE')=(role_name='bep_nha_application'))
 ) x(label,pass)
) SELECT role_name,label,CASE WHEN pass THEN 'PASS' ELSE 'FAIL' END AS status FROM checks ORDER BY role_name,label;
