/**
 * Real-cloud runtime smoke. Use a trusted outbound-capable computer and a dedicated least-privilege
 * application/test LOGIN (never postgres/service_role). Pass credentials in process environment.
 * This script never prints connection strings, passwords, keys, tokens, raw exceptions, or private rows.
 * --auth-only checks existing Auth service without creating accounts. --db-only disables Auth probe.
 * CLOUD_SMOKE_WRITE=1 additionally inserts ONE uniquely named synthetic category in a transaction and
 * unconditionally rolls it back. No user accounts/households are created; no real records are edited.
 */
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const args = new Set(process.argv.slice(2));
const result = [];
let failed = false;
const pass = (name) => { result.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); };
const skip = (name) => { result.push({ name, status: 'SKIP' }); console.log(`SKIP ${name}`); };
const fail = (name, reason) => { failed = true; result.push({ name, status: 'FAIL', reason }); console.error(`FAIL ${name}: ${reason}`); };
const ensure = (condition, reason) => { if (!condition) { const e = new Error('assertion'); e.safeReason = reason; throw e; } };
const safeReason = e => e?.safeReason ?? (typeof e?.code === 'string' && /^[A-Z0-9_]{2,35}$/.test(e.code) ? e.code : 'connection-or-query-error');

async function authSmoke() {
  let phase = 'Auth config';
  try {
    const base = new URL(process.env.SUPABASE_URL ?? '');
    const key = process.env.SUPABASE_ANON_KEY;
    ensure(base.protocol === 'https:' && !base.username && !base.password && !!key, 'SUPABASE_URL_HTTPS_AND_PUBLIC_KEY_REQUIRED');
    // Reject service secrets: accept publishable keys, or a legacy JWT with role=anon.
    let legacyAnon = false;
    if (key.split('.').length === 3) { try { legacyAnon = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'anon'; } catch {} }
    ensure(key.startsWith('sb_publishable_') || legacyAnon, 'PUBLIC_KEY_REQUIRED_NO_SERVICE_KEY');
    pass(phase);
    const get = path => fetch(new URL('/auth/v1' + path, base), { headers: { apikey: key }, signal: AbortSignal.timeout(15000) });
    phase = 'Auth health HTTPS';
    const health = await get('/health');
    ensure(health.ok, `HTTP_${health.status}`); await health.arrayBuffer(); pass(phase);
    phase = 'Auth email verification remains enabled';
    const settings = await get('/settings');
    ensure(settings.ok, `HTTP_${settings.status}`);
    const cfg = await settings.json();
    ensure(cfg.disable_signup === false && cfg.mailer_autoconfirm === false, 'SIGNUP_OR_EMAIL_VERIFICATION_SETTING_DIFFERENT'); pass(phase);
    phase = 'Auth rejects missing bearer token';
    const noToken = await get('/user');
    ensure(noToken.status === 401 || noToken.status === 403, `HTTP_${noToken.status}`); await noToken.arrayBuffer(); pass(phase);
    skip('Auth email delivery/password reset (requires dedicated mailbox fixture)');
  } catch (e) { fail(phase, safeReason(e)); }
}

async function dbSmoke() {
  let phase = 'Database config';
  let client;
  let tx = false;
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    ensure(['postgres:', 'postgresql:'].includes(u.protocol) && u.username && u.password, 'DATABASE_URL_REQUIRED');
    // Prevent accidentally testing through superuser, public API roles or owner.
    const roleName = decodeURIComponent(u.username).split('.')[0];
    ensure(['bep_nha_application', 'bep_nha_backend', 'bep_nha_ci_smoke'].includes(roleName), 'LEAST_PRIVILEGE_LOGIN_REQUIRED');
    // pg connection strings with sslmode query params can override explicit SSL options. Force verified TLS here.
    for (const param of ['sslmode','sslcert','sslkey','sslrootcert','ssl']) u.searchParams.delete(param);
    const ssl = { rejectUnauthorized: true };
    if (process.env.DATABASE_CA_FILE) ssl.ca = await readFile(process.env.DATABASE_CA_FILE, 'utf8');
    pass(phase);
    phase = 'Remote PostgreSQL login + verified TLS';
    client = new pg.Client({ connectionString: u.toString(), ssl, connectionTimeoutMillis: 15000, query_timeout: 20000, application_name: 'bep-nha-cloud-smoke' });
    client.on('error', () => {}); // avoid unhandled connection errors leaking raw connection data
    await client.connect();
    ensure(client.connection.stream.encrypted === true && client.connection.stream.authorized === true, 'TLS_NOT_VERIFIED');
    const setRole = process.env.DATABASE_SET_ROLE;
    if (setRole) { ensure(setRole === 'bep_nha_backend','ROLE_NOT_ALLOWLISTED'); await client.query('SET ROLE bep_nha_backend'); }
    pass(phase);
    phase = 'Runtime role security and grants';
    const { rows: [rights] } = await client.query(`SELECT
      current_user IN ('bep_nha_application','bep_nha_backend','bep_nha_ci_smoke') AS role_ok,
      NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AS restricted,
      pg_has_role(current_user,'bep_nha_backend','USAGE') AS inherited,
      has_schema_privilege(current_user,'bep_nha','USAGE') AS schema_usage,
      has_table_privilege(current_user,'bep_nha.inventory_lots','SELECT') AS can_read_stock,
      NOT has_table_privilege(current_user,'bep_nha.inventory_lots','INSERT,UPDATE,DELETE') AS no_stock_write,
      NOT has_table_privilege(current_user,'bep_nha.chat_messages','SELECT') AS no_raw_chat,
      NOT has_table_privilege(current_user,'bep_nha.ai_messages','SELECT') AS no_raw_ai,
      -- The backend intentionally has no USAGE on auth; resolving 'auth.users' by name
      -- raises 42501 before has_table_privilege can test its denied ACL. Resolve only its OID.
      COALESCE(NOT has_table_privilege(current_user,(SELECT c.oid FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='auth' AND c.relname='users'),'SELECT'),false) AS no_raw_auth,
      has_function_privilege(current_user,'bep_nha.confirm_intake(uuid,uuid,uuid,integer,boolean)','EXECUTE') AS can_confirm
      FROM pg_roles WHERE rolname=current_user`);
    ensure(rights && Object.values(rights).every(x=>x===true),'UNEXPECTED_RUNTIME_PERMISSION'); pass(phase);
    phase = 'Cloud PostgreSQL version / RLS / reference data';
    const { rows:[db] } = await client.query(`SELECT current_setting('server_version_num')::int >= 150000 AS version_ok,
      (SELECT count(*)=46 FROM pg_tables WHERE schemaname='bep_nha' AND rowsecurity) AS rls_ok,
      (SELECT count(*)>=9 FROM bep_nha.categories) AS categories_ok,
      (SELECT count(*)>=7 FROM bep_nha.units) AS units_ok,
      (SELECT count(*)>=18 FROM bep_nha.foods WHERE space_id IS NULL) AS foods_ok,
      (SELECT count(*)>=3 FROM bep_nha.recipes WHERE visibility='public' AND validation_status='validated') AS recipes_ok`);
    ensure(db && Object.values(db).every(x=>x===true),'UNEXPECTED_DATABASE_SCHEMA_OR_REFERENCE_DATA'); pass(phase);
    phase = 'Remote runtime rejects raw group chat query';
    try { await client.query('SELECT count(*) FROM bep_nha.chat_messages WHERE false'); ensure(false,'RAW_CHAT_QUERY_NOT_DENIED'); }
    catch (e) { ensure(e.code === '42501','RAW_CHAT_QUERY_NOT_DENIED'); }
    pass(phase);
    phase = 'Remote runtime rejects direct lot UPDATE';
    try { await client.query('UPDATE bep_nha.inventory_lots SET remaining_qty=remaining_qty WHERE false'); ensure(false,'DIRECT_STOCK_UPDATE_NOT_DENIED'); }
    catch (e) { ensure(e.code === '42501','DIRECT_STOCK_UPDATE_NOT_DENIED'); }
    pass(phase);
    if (process.env.CLOUD_SMOKE_WRITE === '1') {
      phase = 'Synthetic category write and rollback';
      const name = `cloud-smoke-${randomUUID()}`;
      await client.query('BEGIN'); tx=true;
      await client.query('INSERT INTO bep_nha.categories(name) VALUES($1)',[name]);
      let { rows:[inside] } = await client.query('SELECT count(*)::int AS n FROM bep_nha.categories WHERE name=$1',[name]);
      ensure(inside?.n===1,'SYNTHETIC_WRITE_NOT_FOUND');
      await client.query('ROLLBACK'); tx=false;
      let { rows:[after] } = await client.query('SELECT count(*)::int AS n FROM bep_nha.categories WHERE name=$1',[name]);
      ensure(after?.n===0,'ROLLBACK_NOT_VERIFIED'); pass(phase);
    } else skip('Synthetic write/rollback (set CLOUD_SMOKE_WRITE=1 on authorized database)');
    skip('Runtime idempotency / FEFO via actual authenticated API (requires dedicated authenticated synthetic fixture)');
  } catch (e) { fail(phase, safeReason(e)); }
  finally { if(client){ if(tx)try{await client.query('ROLLBACK')}catch{} try{await client.end()}catch{} } }
}
if (args.has('--auth-only') && args.has('--db-only')) { fail('Smoke arguments','CHOOSE_ONE_TEST_SCOPE'); }
else { if (!args.has('--db-only')) await authSmoke(); if (!args.has('--auth-only')) await dbSmoke(); }
console.log(`SUMMARY PASS=${result.filter(x=>x.status==='PASS').length} FAIL=${result.filter(x=>x.status==='FAIL').length} SKIP=${result.filter(x=>x.status==='SKIP').length}`);
if (failed) process.exitCode = 1;
