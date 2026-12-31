// Read-only: check current local instance and Supabase Auth public endpoint.
// No account, password, database credential or token is sent or printed.
import { getConfig } from "../server/config.mjs";
import { assertPublicAuthConfig } from "../server/security.mjs";

const config = getConfig();
let failures = 0;
const say = (ok, message) => {
  console.log((ok ? "OK   " : "FAIL ") + message);
  if (!ok) failures++;
};
const describe = (e) => {
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "TIMEOUT";
  const code = String(e?.cause?.code ?? e?.code ?? e?.name ?? "ERROR");
  return /^[A-Za-z0-9_]+$/.test(code) ? code : "ERROR";
};
const request = (url, options = {}) => fetch(url, {
  ...options, redirect: "error", signal: AbortSignal.timeout(12000),
});

try {
  assertPublicAuthConfig(config);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(config.host) ||
      !Number.isInteger(config.port) || config.port < 1 || config.port > 65535)
    throw Error("Invalid local HOST/PORT");
  // This recovery package is restricted to a Supabase HTTPS project.
  const authOrigin = new URL(config.supabaseUrl).origin;
  if (!new URL(authOrigin).hostname.endsWith(".supabase.co"))
    throw Error("Invalid Supabase project host");

  const host = config.host === "::1" ? "[::1]" : config.host;
  const origin = `http://${host}:${config.port}`;
  console.log("Bep Nha: kiem tra ket noi dang nhap (chi doc)");
  console.log("Thu muc: " + process.cwd());
  console.log("May chu noi bo: " + origin);
  console.log("Auth: " + authOrigin);

  try {
    const r = await request(origin + "/api/config");
    if (!r.ok) throw Error("HTTP_" + r.status);
    const c = await r.json();
    say(!c.demo && c.dataSource === "supabase", "May chu dang chay che do Supabase.");
    say(c.supabaseUrl === config.supabaseUrl && c.anonKey === config.anonKey,
      "Cau hinh may chu giong cau hinh .env hien tai.");
    if (c.authLocalRelay) {
      const relay = await request(origin + "/api/auth-relay/settings");
      say(relay.ok, "Auth relay noi bo HTTP " + relay.status + ".");
    } else console.log("INFO Auth relay khong bat; SDK goi Supabase truc tiep.");
    const health = await request(origin + "/api/health");
    const h = health.ok ? await health.json() : null;
    say(health.ok && h?.status === "ok" && h?.database === "supabase",
      "PostgreSQL health (may chu dang chay).");
  } catch (e) {
    say(false, "Khong doc duoc may chu noi bo: " + describe(e) +
      ". Hay chay KHOI_DONG_BEP_NHA.cmd o cua so rieng.");
  }

  try {
    const r = await request(authOrigin + "/auth/v1/settings", {
      headers: { apikey: config.anonKey, Origin: origin },
    });
    say(r.ok, "Supabase Auth settings HTTP " + r.status + " (publishable key).");
    if (r.ok) {
      const policy = r.headers.get("access-control-allow-origin");
      say(policy === "*" || policy === origin, "Supabase Auth cho phep origin cua Bep Nha.");
    }
  } catch (e) {
    say(false, "Ket noi HTTPS Supabase Auth: " + describe(e));
  }
  try {
    const r = await request(authOrigin + "/auth/v1/token?grant_type=password", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "apikey,authorization,content-type,x-client-info",
      },
    });
    const policy = r.headers.get("access-control-allow-origin");
    say(r.ok && (policy === "*" || policy === origin),
      "CORS kiem tra truoc dang nhap HTTP " + r.status + " (khong dang nhap that).");
  } catch (e) {
    say(false, "CORS preflight: " + describe(e));
  }
} catch {
  say(false, "Cau hinh khong hop le. Chay npm.cmd run check:config de xem huong dan.");
}
console.log(failures ? "Can kiem tra cac muc FAIL." :
  "Cac phep kiem tra dat. Neu trinh duyet van loi, thu cua so an danh va xem Network/Console.");
process.exitCode = failures ? 1 : 0;
