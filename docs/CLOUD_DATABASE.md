# Kết nối Supabase Cloud và bằng chứng kiểm thử CSDL


## Cập nhật v1.1 (khác với bằng chứng Cloud v1.0 bên dưới)

- Migration 07–10 áp dụng nâng cấp tại chỗ. 07 thay ID công thức mẫu không hợp lệ bằng UUID hợp lệ, giữ lịch sử tham chiếu; 08 thêm hai cột ảnh thu nhỏ theo kho; 09 chuyển đổi kho cá nhân sang nhóm qua yêu cầu chủ sở hữu, không tự chuyển dữ liệu lúc migration, và loại bỏ quyền admin của runtime; 10 kiểm tra các migration và tạo hàm schema_version_v11().
- Không chạy lại 01–06 trên CSDL hiện tại; không chạy seed demo 90 trên Cloud. RLS giữ cả 46 bảng. Các kiểm tra fresh-install 05 và bằng chứng dưới đây ghi kết quả tại **v1.0**, không phải xác nhận các luồng v1.1 đã chạy trên Cloud.
- App v1.1 cần cả 07–10 trước khi chạy non-demo; nếu thiếu, startup báo SCHEMA_V11_REQUIRED. Dùng login SQL giới hạn đã có, không khôi phục login CI tạm bị thu hồi. Kiểm tra Windows: npm.cmd run check:config, npm.cmd start, /api/health.
- Đăng ký email thật và reset cần SMTP phù hợp; tài khoản thử auto-confirm chỉ kiểm tra nghiệp vụ sau login, không kiểm tra gửi mail. Xem [hướng dẫn Windows](WINDOWS_SETUP_V11.md).

Kết quả nâng cấp thực tế ngày 28/12/2026: version 11, 46 bảng và 353 cột, 101 FK, 46/46 RLS; 3 seed UUID hợp lệ, 0 seed lỗi còn active, fingerprint dữ liệu người dùng bảo toàn. Quyền runtime marker hợp lệ, global-admin bị thu hồi, raw chat vẫn bị chặn. Xem [báo cáo v1.1](V11_TEST_REPORT.md).

## Kiến trúc đã triển khai

- PostgreSQL 17.12, gói Supabase Free; schema `bep_nha` riêng, 46 bảng, 351 cột, 101 khóa ngoại (có FK với Supabase Auth), RLS 46/46. Data API giữ tắt; frontend không được cấp quyền đọc/ghi schema.
- Hai nhóm quyền nghiệp vụ từ migration `03_supabase.sql`: `bep_nha_backend` và `bep_nha_worker` (NOLOGIN). Hai login triển khai server-side kế thừa quyền tương ứng: `bep_nha_application` và `bep_nha_push_worker`, đều không superuser, không bypass RLS, không tạo DB/role, không replication, giới hạn 4 kết nối. Runtime không dùng postgres/service_role hoặc mật khẩu quản trị.
- Auth sử dụng Supabase Auth email/mật khẩu, public publishable key, yêu cầu xác minh email. Backend xác thực access token qua `/auth/v1/user`, lấy `id` người dùng từ phản hồi xác minh. Không nhận actor/role từ JSON phía client. Không có khóa dịch vụ hoặc mật khẩu trong repo.
- `06_verified_storage_reference.sql` bổ sung 2 mốc nhắc tham khảo có nguồn cho thịt gà tươi sống/ngăn mát ≤ 4°C (1 ngày) và thịt heo tươi sống dạng miếng, không xay/ngăn mát ≤ 4°C (3 ngày). Chỉ đề xuất sau xác nhận điều kiện bảo quản, không biến thành hạn sử dụng thực tế hoặc bảo chứng an toàn.

## Cấu hình môi trường (không đưa secret lên GitHub)

Sử dụng máy/môi trường có kết nối outbound TCP PostgreSQL, đọc đúng thông tin **Connect → Direct → Session pooler** (IPv4) hoặc Direct connection (IPv6) trong dashboard dự án. `DATABASE_URL` và `WORKER_DATABASE_URL` là URL của login hạn chế tương ứng; không dùng tài khoản `postgres`. Pooler thường có dạng `postgresql://<role>.<project-ref>:<encoded-password>@<pooler-host>:5432/postgres`. Dùng TLS kiểm chứng chứng thư. Tải [CA chính thức của Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement) trong Database Settings (ví dụ `prod-ca-2021.crt`) và đặt `DATABASE_CA_FILE` tới tệp CA. GitHub runner đã cần CA này để vượt lỗi `SELF_SIGNED_CERT_IN_CHAIN`; không tắt kiểm chứng chứng thư.

Tạo file riêng có quyền đọc hạn chế hoặc biến môi trường trong hệ thống secret của host triển khai (không commit, không ghi log). Tham khảo `.env.example`:
- `SUPABASE_URL`: Project URL HTTPS.
- `SUPABASE_ANON_KEY`: publishable key hoặc legacy anon key, không phải service secret.
- `DATABASE_URL`: private connection string của `bep_nha_application`.
- `WORKER_DATABASE_URL`: private connection string của `bep_nha_push_worker` nếu vận hành worker riêng.
- `DATABASE_SET_ROLE`/`WORKER_DATABASE_SET_ROLE`: không cần khi login đã INHERIT quyền tương ứng; nếu dùng login NOINHERIT, chỉ cấu hình đúng nhóm quyền đã cho phép.

Bản cấu hình triển khai thật được chuẩn bị riêng ngoài mã nguồn, file `.env.database` được Git ignore. Không gửi mật khẩu hoặc connection string vào chat. Khi đổi môi trường, dùng cơ chế nhập bí mật của nơi triển khai hoặc tạo/đổi mật khẩu login dưới quyền chủ dự án. Hạn chế pool <= 4 kết nối mỗi login. Khi dùng public GitHub Actions, chỉ cấu hình secret đã được phép; không đưa mật khẩu vào workflow/yaml, biến public, artifact, commit hoặc log. Không dùng runner công khai để né phê duyệt truy cập.

## Cách kiểm thử lại

1. Trên dự án vừa migration 01–04, chạy `05_cloud_smoke.sql` **trước 06 hoặc trước khi có người dùng thật** vì smoke fresh-install cố ý kiểm tra bảng hướng dẫn và dữ liệu riêng đều rỗng.
2. Sau đó chạy `06_verified_storage_reference.sql` nếu muốn nạp hai hướng dẫn tham khảo đã kiểm chứng; các dòng định danh cố định và `ON CONFLICT DO NOTHING` tránh nạp lặp.
3. Chạy `93_cloud_transaction_smoke.sql` trong SQL Editor của chủ dự án để kiểm thử luồng nghiệp vụ, bằng dữ liệu tổng hợp và `ROLLBACK`; không chạy chung transaction đang làm việc khác, không xóa lệnh rollback. Script dùng hai placeholder FK Auth không có email, mật khẩu hay token; không phải test login Auth. Sau khi chạy phải xác nhận tất cả số fixture bằng 0.
4. Chạy `94_cloud_runtime_roles_smoke.sql` (SELECT-only) để kiểm tra metadata phân quyền. Cần đủ 24 dòng PASS cho 2 login đã triển khai.
5. Kiểm thử từ ứng dụng trên máy có TCP outbound, sau khi nạp env bí mật: `node tests/cloud-runtime-smoke.mjs`. Hoặc `node --env-file=.env.database tests/cloud-runtime-smoke.mjs` trên máy có file private. `--auth-only` hoặc `--db-only` tách phạm vi; mặc định kiểm thử DB chỉ đọc/kiểm tra chặn quyền. Tùy chọn `CLOUD_SMOKE_WRITE=1` (chỉ trên dự án đã đồng ý cho phép kiểm thử) thêm duy nhất 1 category synthetic tên ngẫu nhiên trong một transaction và xác minh rollback. Script không ghi password, API key, connection string, JWT hoặc raw exception ra console.

## Kết quả thực tế 28/12/2026 (giờ Việt Nam)

| Ca / môi trường | Kết quả | Bằng chứng |
|---|---|---|
| Migration và bảo mật fresh install, SQL Editor của PostgreSQL Cloud 17.12 | 27/27 PASS | `docs/evidence/cloud_smoke_05.csv` |
| Role metadata kiểm tra quyền ứng dụng/worker, Cloud SQL Editor | 24/24 PASS | `docs/evidence/cloud_role_checks.csv` |
| Dữ liệu tham khảo 06 (sau 05) | 2 dòng đúng; người dùng/hộ/lô đều 0 | `docs/evidence/cloud_storage_06.csv` |
| Business procedures, Cloud SQL Editor | 16 kiểm tra PASS; rollback, 0 fixture Auth, profile, hộ | `docs/evidence/cloud_transaction_93.csv` |
| Supabase Auth HTTPS, Node | 4 PASS, 0 FAIL, 1 SKIP: chưa test gửi email xác minh/đặt lại mật khẩu | `docs/evidence/cloud_auth_https.log` |
| Remote login từ cloud computer, Node pg (lần đầu) | FAIL tại phân giải DNS/TCP trước bước TLS với lỗi `EAI_AGAIN` | `docs/evidence/cloud_runtime_login.log` |
| GitHub Actions, runtime login với Supabase thật, CA/TLS và Auth HTTPS | **10 PASS, 0 FAIL, 3 SKIP** (4 Auth HTTPS; 6 DB/config/role/schema/chặn quyền) | [Run 3](https://github.com/NTanTai004/BepNha/actions/runs/52211490884), `docs/evidence/cloud_ci_runtime.md` |
| Express API non-demo, GitHub Actions loopback | **PASS**, `GET /api/health`: `{"status":"ok","database":"supabase"}`; SELECT 1 bằng pool thật | [Job 161456232662](https://github.com/NTanTai004/BepNha/actions/runs/52211490884/job/161456232662) |

16 kiểm tra business SQL chạy thật: profile idempotency, draft chưa tạo tồn kho, confirm intake chống trùng, đổi 0,2kg + 0,15kg → 350g, người ngoài không xuất kho, thiếu cộng dồn 150g, từ chối 351g, rollback số dư 350g, FEFO 220g (A0/B130) và retry, thiếu còn 120g, tick checklist không nhập kho, xác nhận mua 120g và retry còn 250g, lịch sử chat từ lúc gia nhập, AI riêng tư, thu hồi chặn tin nhắn, kiểm tra deferred constraints. Tất cả fixture được rollback.

Kết luận cập nhật 09:43 ICT: trở ngại DNS của máy cloud ban đầu đã được vượt qua bằng kiểm thử GitHub Actions được chủ dự án phê duyệt. Đã xác minh login SQL giới hạn, TLS kiểm chứng CA, đọc schema/dữ liệu tham chiếu, các quyền bị từ chối và API Express thật chạy non-demo. GitHub workflow chỉ chạy thủ công, không tạo tài khoản, không ghi dữ liệu. Login và ba secret tạm đã xóa, hai login triển khai chính vẫn tồn tại. Chưa nghiệm thu vòng đời email, nghiệp vụ qua API với tài khoản Auth thật, worker Cloud, storage, push hoặc Gemini thực tế. Không phải đã triển khai URL ứng dụng production. Kiểm thử lại bằng login riêng được phê duyệt; không dùng secret tạm đã thu hồi.
