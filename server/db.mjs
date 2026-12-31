import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";
const roleSql = (role) => {
  if (!["bep_nha_backend", "bep_nha_worker"].includes(role))
    throw Error("Invalid configured database role");
  return `SET LOCAL ROLE ${role}`;
};
export async function liveDb(url, role, expected = "backend") {
  if (!url) throw Error("DATABASE_URL is required. See README.md.");
  // Keep TLS certificate verification enabled; SSL query parameters are removed since node-postgres otherwise overrides the SSL config.
  let uri;
  try {
    uri = new URL(url);
  } catch {
    throw Error("Invalid DATABASE_URL");
  }
  if (!["postgres:", "postgresql:"].includes(uri.protocol))
    throw Error("Invalid DB URL");
  if (["host", "your-host", "your-pooler-host", "your-project.supabase.co"].includes(uri.hostname))
    throw Object.assign(Error("DATABASE_URL still contains an example host"), { code: "DATABASE_PLACEHOLDER" });
  for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert", "ssl"])
    uri.searchParams.delete(key);
  const ca = process.env.DATABASE_CA_FILE
    ? await readFile(process.env.DATABASE_CA_FILE, "utf8")
    : undefined;
  const pool = new pg.Pool({
    connectionString: uri.href,
    ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 3,
    connectionTimeoutMillis: 12000,
    idleTimeoutMillis: 30000,
  });
  pool.on("error", (err) =>
    console.warn(
      "Database connection interrupted:",
      err.code ?? "PG_POOL_ERROR",
    ),
  );
  const db = {
    mode: "supabase",
    async tx(fn) {
      const conn = await pool.connect();
      try {
        await conn.query("BEGIN");
        if (role) await conn.query(roleSql(role));
        await conn.query("SET LOCAL search_path TO bep_nha, pg_catalog");
        const out = await fn(conn);
        await conn.query("COMMIT");
        return out;
      } catch (e) {
        await conn.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
  try {
    await db.tx(async (c) => {
      const r = await c.query(
        "SELECT current_user AS name, pg_has_role(current_user, 'bep_nha_backend', 'USAGE') AS backend, pg_has_role(current_user, 'bep_nha_worker', 'USAGE') AS worker, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user",
      );
      if (
        !r.rows[0]?.[expected] ||
        r.rows[0].rolsuper ||
        r.rows[0].rolbypassrls ||
        r.rows[0][expected === "backend" ? "worker" : "backend"]
      )
        throw Error("Configured account does not inherit the restricted role");
      await c.query(
        r.rows[0].backend
          ? "SELECT 1 FROM bep_nha.categories LIMIT 1"
          : "SELECT 1 FROM bep_nha.spaces LIMIT 1",
      );
    });
  } catch (e) {
    await pool.end().catch(() => {});
    throw e;
  }
  return db;
}
export async function localDb({ authUsers = [] } = {}) {
  const db = new PGlite();
  await db.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);",
  );
  for (const name of [
    "01_schema.sql",
    "02_functions.sql",
    "03_supabase.sql",
    "04_catalog_seed.sql",
    "06_verified_storage_reference.sql",
    "07_v11_recipes.sql",
    "08_v11_food_images.sql",
    "09_v11_household.sql",
    "10_v11_schema_ready.sql",
    "11_v12_dietary_groups.sql",
    "12_v15_spaces.sql",
    "13_v15_ai_archive.sql",
    "14_v15_chat_recall.sql",
  ])
    await db.exec(await readFile(resolve("database", name), "utf8"));
  for (const u of authUsers) {
    await db.query("INSERT INTO auth.users VALUES ($1)", [u.id]);
    // Explicit isolated QA fixture only; local CLI demo never supplies testRole.
    // No route or live database code accepts role from client supplied attributes.
    if (u.testRole === "admin") {
      const profile = await db.query(
        "SELECT bep_nha.ensure_profile($1,$2) AS id",
        [u.id, u.user_metadata?.display_name ?? "QA administrator"],
      );
      await db.query("UPDATE bep_nha.app_users SET role='admin' WHERE id=$1", [
        profile.rows[0].id,
      ]);
    }
  }
  let queue = Promise.resolve();
  const serial = (fn) => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  return {
    mode: "local-test",
    tx: (fn, role = "bep_nha_backend") =>
      serial(() =>
        db.transaction(async (tx) => {
          await tx.query(roleSql(role));
          await tx.exec("SET LOCAL search_path TO bep_nha, pg_catalog");
          return fn(tx);
        }),
      ),
    close: () => db.close(),
  };
}
export const all = async (c, sql, params = []) =>
  (await c.query(sql, params)).rows;
export const one = async (c, sql, params = []) =>
  (await all(c, sql, params))[0] ?? null;
