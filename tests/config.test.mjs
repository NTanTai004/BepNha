import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { assertPublicAuthConfig } from "../server/security.mjs";

test("v1.1 rejects the template Auth URL immediately", () => {
  assert.throws(() => assertPublicAuthConfig({
    supabaseUrl: "https://your-project.supabase.co",
    anonKey: "sb_publishable_fixture"
  }), /example/);
});

const fixture = {
  SUPABASE_URL: "https://project.example.test",
  SUPABASE_ANON_KEY: "sb_publishable_fixture",
  DATABASE_URL: "postgresql://limited_role.project:synthetic_secret@pooler.example.test:5432/postgres",
  DATABASE_CA_FILE: "",
  WORKER_DATABASE_URL: "",
  GEMINI_API_KEY: "synthetic_gemini_secret",
  BEPNHA_LOCAL_DEMO: "0",
  LOCAL_TEST_MODE: "0"
};
function diagnostic(overrides = {}) {
  const r = spawnSync(process.execPath, ["scripts/check-config.mjs"], { encoding: "utf8", env: { ...process.env, ...fixture, ...overrides } });
  return { code: r.status, output: r.stdout + r.stderr };
}
test("v1.1 checks effective config without printing any key/password", () => {
  const r = diagnostic();
  assert.equal(r.code, 0);
  assert.match(r.output, /Auth host: project.example.test/);
  assert.match(r.output, /pooler.example.test/);
  for (const secret of ["synthetic_secret", "synthetic_gemini_secret", "sb_publishable_fixture", "postgresql://"]) assert.ok(!r.output.includes(secret));
});
test("v1.1 diagnostics rejects placeholder DB host, admin role and missing CA", () => {
  assert.notEqual(diagnostic({ DATABASE_URL: "postgresql://limited:synthetic_secret@host:5432/postgres" }).code, 0);
  assert.notEqual(diagnostic({ DATABASE_URL: "postgresql://postgres:synthetic_secret@pooler.example.test:5432/postgres" }).code, 0);
  assert.notEqual(diagnostic({ DATABASE_CA_FILE: "./nonexistent-fixture-cert.crt" }).code, 0);
});
