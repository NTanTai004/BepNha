// Local configuration diagnostics: no connection, no secret, no full URLs containing credentials.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { getConfig } from "../server/config.mjs";
import { geminiRuntimeStatus, ollamaRuntimeStatus } from "../server/ai-chat.mjs";
import { assertPublicAuthConfig, isPublicSupabaseKey } from "../server/security.mjs";

const config = getConfig();
let fails = 0;
const check = (ok, label, hint = "") => {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${!ok && hint ? ": " + hint : ""}`);
  if (!ok) fails++;
};
console.log("Bếp Nhà — kiểm tra cấu hình cục bộ (không kết nối mạng, không in bí mật)");
const demo = process.env.BEPNHA_LOCAL_DEMO === "1" || process.env.LOCAL_TEST_MODE === "1";
if (demo) {
  console.log("Đang có biến chọn DEMO; nếu dùng Cloud, hãy xóa BEPNHA_LOCAL_DEMO / LOCAL_TEST_MODE.");
}
let authOK = false;
try { assertPublicAuthConfig(config); authOK = true; } catch {}
check(authOK, "Supabase Auth", "kiểm tra URL thật và Publishable/anon key trong .env");
check(isPublicSupabaseKey(config.anonKey), "API key công khai", "không dùng service_role hoặc sb_secret");
let supabaseHost;
try {
  const u = new URL(config.supabaseUrl);
  if (!u.username && !u.password && !u.search && !u.hash && u.pathname === "/") supabaseHost = u.hostname;
} catch {}
if (supabaseHost) console.log("Auth host:", supabaseHost);

function checkDb(value, name) {
  let url;
  try { url = new URL(value); } catch {}
  const valid = url && ["postgres:", "postgresql:"].includes(url.protocol) && !["host","your-host","your-pooler-host"].includes(url.hostname) && url.username && url.password;
  check(Boolean(valid), name, "điền connection string của login SQL hạn chế");
  if (valid) {
    const appRole = decodeURIComponent(url.username).split(".")[0];
    check(!["postgres","supabase_admin","service_role"].includes(appRole), name + " role", "không dùng tài khoản quản trị");
    console.log(name + " host:", url.hostname, "port:", url.port || "5432");
  }
}
checkDb(config.databaseUrl, "DATABASE_URL");
if (config.workerUrl) checkDb(config.workerUrl, "WORKER_DATABASE_URL");
else console.log("INFO  WORKER_DATABASE_URL chưa cấu hình (nhắc việc tự động chưa chạy).");
if (process.env.DATABASE_CA_FILE) {
  check(existsSync(resolve(process.env.DATABASE_CA_FILE)), "Chứng thư DATABASE_CA_FILE", "đường dẫn tệp CA không tồn tại");
} else console.log("INFO  Chưa chỉ định DATABASE_CA_FILE; pooler có thể cần CA chính thức. Không tắt TLS.");
const geminiStatus=geminiRuntimeStatus({...config,geminiLiveDataDisabled:!demo});
console.log("INFO  Gemini:", {
  ready:"sẵn sàng tự gọi trong demo (chưa kiểm tra dịch vụ).",
  live_data_disabled:"tắt trong chế độ Supabase; dữ liệu thật không gửi tới Google.",
  test_mode_disabled:"demo chưa bật GEMINI_TEST_MODE=1 trên loopback, hoặc đang chạy production.",
  missing_key:"demo chưa có GEMINI_API_KEY.",
}[geminiStatus]);
const ollamaStatus=ollamaRuntimeStatus(config);
console.log("INFO  AI cục bộ:", {
  ready:"cấu hình hợp lệ; kiểm tra kết nối thật bằng npm run test:ollama:live.",
  ollama_disabled:"chưa bật (OLLAMA_ENABLED=1).",
  ollama_cloud_guard:"cần tắt cloud của Ollama và đặt OLLAMA_NO_CLOUD=1.",
  ollama_invalid_model:"model không hỗ trợ.",
}[ollamaStatus]);
console.log(fails ? "Cần sửa cấu hình ở trên trước khi chạy Cloud." : "Cấu hình hợp lệ về hình thức; dùng npm start và /api/health để kiểm tra kết nối thật.");
process.exitCode = fails ? 1 : 0;
