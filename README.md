# Bếp Nhà 🥬 — v1.5

**Ứng dụng quản lý thực phẩm và gợi ý thực đơn thông minh cho cá nhân, gia đình.**

Một căn bếp chung, nơi người dùng biết đang có gì, món nào phù hợp, hôm nay nấu gì và cần mua gì. Giao diện tiếng Việt, responsive PWA theo thiết kế đã duyệt.

## Bản v1.5: AI cục bộ, công thức và kế hoạch linh hoạt
- Ollama với Qwen3 chạy trên máy chủ, tự động sinh văn bản cả khi dùng kho Supabase thật; không phí API. Chỉ bật model local cài sẵn và cloud đã tắt. Gemini miễn phí vẫn dùng cho demo giả lập. Thống kê, hạn dùng, bộ lọc và thao tác đụng dữ liệu vẫn do nghiệp vụ xác minh.
- Hiển thị đúng nguyên nhân khi AI bị tắt, thiếu cấu hình, không chạy được, bận hoặc lỗi. [Cài Ollama và chạy smoke](docs/OLLAMA_LOCAL_AI.md).
- Mỗi tài khoản tạo tối đa một không gian hoạt động; vẫn có thể tham gia nhóm khác theo lời mời. Chủ kho có thể xóa khỏi danh sách hoạt động sau xác nhận; dữ liệu cũ được lưu trữ nội bộ, không còn truy cập qua app. Kho trùng của phiên bản cũ không tự xóa. [Quản lý không gian và nâng cấp SQL](docs/V15_SPACES.md).
- Nhập công thức tự động chỉ giữ đường dẫn công khai có dữ liệu Recipe; OCR ảnh và dán văn bản được bỏ theo thử nghiệm thực tế, nhập/sửa thủ công giữ nguyên. [Hướng dẫn nhập link](docs/V15_RECIPE_IMPORT.md).
- Hỏi chatbot “Tạo công thức mới…” để sinh bản nháp có nguyên liệu, đơn vị, lượng và bước nấu; kiểm tra/chỉnh sửa rồi lưu. Chỉ công thức đã lưu được dùng trong gợi ý món và kế hoạch. [Tạo công thức từ AI](docs/V15_AI_RECIPE_DRAFT.md).
- Gợi ý kế hoạch chọn tối nay, ngày mai, ngày/bữa cụ thể, cả tuần hoặc 1–7 ngày tùy chọn. Ước tính FEFO tuần tự, tính bữa dự kiến đang hoạt động, chỉnh sửa và lưu nháp trước khi kích hoạt; không trừ kho. [Kế hoạch linh hoạt](docs/V15_PLAN_TIMING.md).
- [Nâng cấp nhanh trên Windows](docs/V15_UPGRADE_WINDOWS.md) · [Báo cáo kiểm thử v1.5](docs/V15_TEST_REPORT.md).
- Từ v1.2–v1.4, chỉ chạy `database/12_v15_spaces.sql` trước khi khởi động Cloud v1.5.

## Bản v1.4: giao diện hình ảnh và trải nghiệm trên điện thoại

- Giao diện xác thực mới (đăng nhập, đăng ký, quên/đặt lại mật khẩu), ảnh bữa cơm Việt tạo riêng, WebP responsive, không tải ảnh bên ngoài.
- Làm mới cả tám màn hình bên trong; ảnh minh họa đủ 18 thực phẩm danh mục khởi tạo, bộ ảnh không thay thế ảnh riêng của người dùng. Hiệu ứng chuyển trang/hover nhẹ và hỗ trợ giảm chuyển động.
- Navigation thân thiện ngón tay, chế độ tablet, vùng chạm >=44px cho thao tác chính, ô nhập 16px trên mobile, safe area và bố cục chat ngang/dọc. Kiểm thử trên Chromium ở 320/360/390/414/768/844 CSS px; không phải kiểm thử thiết bị vật lý.
- Hội thoại AI và khẩu vị riêng mỗi tài khoản, kể cả khi cùng hộ. Kho chung; chỉ khi chọn người cùng ăn mới áp dụng khẩu vị của họ. Không cần migration mới từ v1.3.
- Kiểm thử mới: `npm run test:mobile`, `npm run test:auth-ui`; xem [ghi chú nâng cấp](docs/V14_UI_MOBILE.md).

## Bản v1.3: giao diện hội thoại và Gemini tự động

- Chatbot dạng ngăn kéo trên máy tính và toàn màn hình trên điện thoại, khung tin nhắn cuộn riêng, composer cố định, gợi ý nhanh, lịch sử, trạng thái đang trả lời, sao chép và định dạng văn bản an toàn.
- Khi chạy **local demo** (18+, dữ liệu giả lập), có API key và GEMINI_TEST_MODE=1, Gemini tự gọi khi gửi, không cần chọn từng lượt. Nút Tắt AI chuyển về thuật toán cho phiên này. Backend không cho gọi Gemini nếu kết nối kho Supabase thật. Không cần migration mới so với v1.2.
- [Cách chạy thử Gemini](docs/GEMINI_DEVELOPER_TEST.md).

## Bản v1.2: bộ lọc khẩu vị chung và Gemini
- Lưu nhóm kiêng cá/chế phẩm cá, hải sản, không ăn cay trong Cài đặt; vẫn giữ lựa chọn nguyên liệu riêng. Thích/không thích là điểm mềm; cần tránh/dị ứng loại trước khi xếp hạng.
- Gợi ý món, chatbot và lập kế hoạch dùng một bộ lọc. Công thức rõ chứa nhóm kiêng bị loại; gia vị/chế phẩm chưa rõ hoặc chỉ nhắc trong bước nấu được tách sang “Cần kiểm tra thành phần”, không có nút lên món từ danh sách này.
- Chatbot nhận diện điều kiện tạm thời theo lượt, cho xem và sửa trước khi gửi. Không tự thay đổi hồ sơ. Gemini sinh văn bản khi được cấu hình/đồng ý với dữ liệu thử phi cá nhân; kiểm tra đầu ra theo điều kiện kiêng và fallback nếu phát hiện vi phạm.
- **Nâng cấp v1.1: chỉ chạy migration 11** trước khi khởi động v1.2. Xem [hướng dẫn v1.2](docs/V12_DIETARY.md).

## Bản v1.1: sau nghiệm thu thực tế

- Nhập nhanh nhiều thực phẩm, tìm hoặc thêm tên mới, đơn vị g/kg, ml/l, cái/quả, số lượng chính xác hoặc ước tính, hạn thật hoặc mốc tham khảo; xác nhận mới ghi kho. Ảnh riêng được thu nhỏ/lưu theo kho, có hình minh họa theo nhóm nếu chưa có ảnh.
- Chủ động **rút ba phương thức nhập tự động bằng hóa đơn, barcode và ảnh món ăn khỏi giao diện nhập kho** vì chưa đạt mục đích thực tế; không nhận diện bừa hoặc tự ghi lượng/hạn. Từ v1.5, OCR ảnh công thức và nhập tự động từ văn bản cũng được rút theo nghiệm thu người dùng; nhập nhanh, nhập công thức thủ công và nhập qua URL vẫn giữ nguyên. Không cần tải model nhận diện món/OCR khi build.
- Sửa lỗi ba ID công thức mẫu không hợp lệ; thay bằng dữ liệu mẫu cấu trúc có UUID hợp lệ. Công thức người dùng có thể chỉnh sửa/ẩn, chọn nhiều nguyên liệu; nhập bản nháp chỉ từ URL công thức công khai được hỗ trợ hoặc nhập thủ công, có kiểm tra trước khi lưu. Công thức riêng giữ phạm vi quyền. Có bảo toàn snapshot thực đơn lịch sử.
- Luồng gợi ý theo tối nay, ngày mai, ngày/bữa cụ thể, cả tuần hoặc 1–7 ngày tùy chọn → thực đơn ngày/tuần → thiếu nguyên liệu → checklist mua sắm → xác nhận nấu có FEFO; chọn nhiều mục tại những bước cần chọn nhiều.
- Người dùng chính có thể **chuyển kho cá nhân thành kho gia đình chung** với cùng ID và dữ liệu, xác nhận trước khi chia sẻ. Thành viên được mời không tự chia sẻ kho cá nhân của họ. Chat riêng theo nhóm, chỉ thấy tin từ lần tham gia hiện tại. Sở thích/dị ứng và AI riêng theo tài khoản. Không có giao diện/quyền quản trị toàn hệ thống dành cho người dùng.
- Trợ lý AI có chế độ thuật toán nội bộ và tích hợp Gemini sinh văn bản tự do dành cho kiểm thử phát triển có điều kiện. Không gửi kho thực tế/nội dung chat nhóm, không tự thực hiện thay đổi. Xem [điều kiện và cách thử Gemini](docs/GEMINI_DEVELOPER_TEST.md).
- Bổ sung kiểm tra cấu hình trước khi chạy: không chấp nhận URL mẫu, key quản trị; thông báo lỗi Auth/SSL rõ hơn. SQL/TLS luôn kiểm tra chứng thư.

## Công nghệ

- React + TypeScript + Vite, Node.js từ 22.18, Express REST, Socket.IO, Zod, PWA.
- Supabase Cloud PostgreSQL, schema riêng `bep_nha`: 46 bảng, RLS cho toàn bộ bảng; dữ liệu qua backend giới hạn quyền. Supabase Auth email/mật khẩu, xác minh và đặt lại mật khẩu; không bật Data API.
- PGlite cho demo cục bộ và SQL/API test; PostgreSQL native cho TLS, persistence và concurrency độc lập. PWA chỉ cache tài nguyên tĩnh, không cache kho/token/tin nhắn.
- URL công thức được kiểm tra an toàn, chỉ chấp nhận metadata Recipe công khai có cấu trúc; không hỗ trợ mọi website. Nếu không đọc được URL, nhập thủ công các trường. [Thay đổi v1.5](docs/V15_RECIPE_IMPORT.md).

```text
src/                    Màn hình React, forms, client API
server/                 REST, Auth, nghiệp vụ, worker, storage
database/               Schema, hàm SQL, migration và test SQL
public/                 Logo, manifest, service worker, ảnh minh họa
scripts/                Chuẩn bị asset, kiểm tra cấu hình
tests/                  Unit, SQL, HTTP, Socket.IO, browser, nâng cấp
docs/                   Tài liệu kết nối và nghiệm thu
```

## 1. Chạy demo độc lập (không cần DB hoặc key)

```bash
npm ci
npm run build
BEPNHA_LOCAL_DEMO=1 npm start
```

Windows PowerShell:

```powershell
npm.cmd ci
npm.cmd run build
$env:BEPNHA_LOCAL_DEMO='1'
npm.cmd start
```

Mở http://127.0.0.1:3000, chọn một tài khoản thử. Demo lưu dữ liệu trong bộ nhớ, mất khi dừng server. Chỉ chạy loopback, không dùng demo auth với dữ liệu/tài khoản thật. Không chạy demo với `NODE_ENV=production`.

Phát triển frontend và backend đồng thời với biến demo thích hợp: `npm run dev`, mở Vite localhost:5173. Không chỉ chạy Vite khi backend chưa chạy.

## 2. Chạy thật với Supabase Cloud

**Nếu đã có CSDL v1.2, v1.3 hoặc v1.4:** chỉ áp dụng [12_v15_spaces.sql](database/12_v15_spaces.sql), không chạy lại các migration cũ.

**Nếu đã có CSDL v1.1:** áp dụng [11_v12_dietary_groups.sql](database/11_v12_dietary_groups.sql) và sau đó migration 12.

**Nếu đã có CSDL v1.0.1: không chạy lại các migration 01–06.** Sao lưu theo khả năng của project trước khi nâng cấp và áp dụng đúng thứ tự:

```text
07_v11_recipes.sql
08_v11_food_images.sql
09_v11_household.sql
10_v11_schema_ready.sql
11_v12_dietary_groups.sql
12_v15_spaces.sql
```

Với CSDL hiện có quy mô đồ án, có thể chạy một lần file [upgrade_v11_guarded.sql](database/upgrade_v11_guarded.sql) thay cho bốn file trên. Đây là bản ghép của 07–10 trong một transaction, kiểm tra fingerprint dữ liệu người dùng và RLS trước khi commit; nếu khác, rollback toàn bộ. Không cần chạy thêm cả hai cách.

Migration không tự chuyển kho cá nhân của người dùng thành kho chung. Chủ kho thực hiện qua xác nhận trong giao diện. Migration 07 sửa công thức mẫu và bảo vệ lịch sử, 08 thêm ảnh riêng, 09 chuẩn bị chuyển nhóm và thu hồi quyền admin không cần thiết, 10 xác nhận hoàn thành. Backend v1.5 chạy Cloud sẽ dừng rõ ràng nếu thiếu marker schema v1.5. Nếu dùng file guarded 07–10, chạy tiếp migration 11 và 12. Migration 12 không tự xóa kho hiện có; mở rộng ràng buộc kế hoạch để lưu đúng 2–6 ngày tùy chọn, giữ nguyên kế hoạch ngày/tuần cũ. [Gợi ý theo thời điểm](docs/V15_PLAN_TIMING.md).

Với **dự án Supabase mới**, áp dụng 01_schema, 02_functions, 03_supabase, 04_catalog_seed, sau đó 05_cloud_smoke (SELECT-only kiểm tra fresh install) nếu muốn kiểm tra, 06_verified_storage_reference và 07–12. Không chạy seed demo 90 trên Cloud.

1. Bảo đảm login backend kế thừa `bep_nha_backend` và worker tùy chọn kế thừa `bep_nha_worker`; không dùng postgres/service_role để chạy app.
2. Chép `.env.example` thành `.env`, giữ template sạch. Đặt `SUPABASE_URL`, `SUPABASE_ANON_KEY` công khai, `DATABASE_URL` giới hạn quyền. Tùy chọn worker. Dùng đúng Session pooler 5432, TLS kiểm chứng CA chính thức với `DATABASE_CA_FILE`. Không commit bí mật và không tắt TLS.
3. Cấu hình Auth Site URL/Redirect URL chính xác; trên Windows localhost app mặc định là `http://127.0.0.1:3000`. Supabase SMTP mặc định giới hạn người nhận và số lần gửi. Có thể dùng riêng tài khoản test Auto Confirm cho nghiệm thu nghiệp vụ, không tắt email verification toàn hệ thống.
4. Chạy npm ci, npm run build, npm run check:config (chỉ kiểm tra hình thức và không in mật khẩu), npm start. Xóa biến demo trước khi chạy thật.
5. Kiểm tra http://127.0.0.1:3000/api/health trả `{"status":"ok","database":"supabase"}`. Sau đó test đăng nhập, nhập và lưu dữ liệu sau khi restart.

Hướng dẫn cụ thể: [Windows v1.1](docs/WINDOWS_SETUP_V11.md), [CSDL Cloud](docs/CLOUD_DATABASE.md), [công thức](docs/RECIPES_V11.md), [nhóm](docs/V11_HOUSEHOLD.md).

Tùy chọn:
- Worker/Push: `WORKER_DATABASE_URL`, VAPID key riêng, permission thiết bị, HTTPS. Thiếu worker thì cảnh báo dashboard vẫn tính trực tiếp.
- Ảnh của thực phẩm tự tạo: lưu PostgreSQL theo kho, không cần Supabase Storage riêng. Ảnh **tin nhắn** gia đình có thể dùng bucket riêng hoặc thư mục server private. Không bật public bucket.
- Gemini: chỉ bật cấu hình developer test tại loopback, trong local demo, với người lớn và dữ liệu tổng hợp không riêng tư, theo điều khoản hiện hành. Không có key/tắt AI/lỗi dịch vụ thì ghi rõ chế độ thuật toán, không giả câu trả lời là Gemini.
- AI cục bộ: [Ollama](docs/OLLAMA_LOCAL_AI.md), chỉ endpoint loopback. Mô hình phải cài trên máy chạy server; không cần key.
- Docker: chuẩn bị cấu hình riêng trước khi chạy docker compose up --build; không đưa demo lên mạng.

## 3. Quy tắc nghiệp vụ

- Nháp không làm tăng kho. Xác nhận lượng thật/ước tính sau review và request UUID chống lặp; chỉ xác nhận đã nấu mới trừ kho. FEFO ưu tiên lô sớm nhất đủ điều kiện. Hạn nhãn thật khác mốc tham khảo bảo quản; không bảo đảm an toàn thực phẩm.
- Đọc/ghi theo không gian, chủ nhóm quản lý thành viên. Người xem chỉ xem. Chuyển đổi kho cá nhân chia sẻ kho, plans và snapshots hiện có sau xác nhận; nội dung công thức riêng và AI riêng vẫn hạn chế quyền. Mời thành viên khác không nhập kho riêng của họ vào nhóm.
- Tin nhắn, phản hồi, ảnh, ghim, react và unread chỉ thuộc đợt tham gia hiện tại; Socket.IO kiểm tra lại membership trước báo làm mới.
- Thống kê theo ledger, không cộng đơn vị khác nhau và không bịa chi phí. Checklist không tự tạo tồn kho trước xác nhận mua.

## 4. Kiểm thử

```bash
npm test
npm run test:db
npm run test:http
npm run test:realtime
npm run test:regression
npm run test:upgrade
node tests/pantry-v11-http.mjs
npm run test:v11
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:v11
node tests/v15-ollama-browser.mjs
node tests/v15-spaces-browser.mjs
node tests/v15-plan-browser.mjs
```

[Báo cáo kiểm thử v1.1](docs/V11_TEST_REPORT.md) và [bằng chứng CI](docs/evidence/v11_ci_results.md). [Ma trận nghiệm thu v1.1](docs/V11_ACCEPTANCE.md) ghi các ca toàn bộ chức năng và cách phân biệt kiểm thử tự động với thực tế. [Tái hiện lỗi gốc](docs/evidence/v11_baseline_repro.md) ghi bằng chứng v1.0.1 trả 422 UUID không hợp lệ; việc tạo kho khác ID không đáp ứng yêu cầu chuyển đổi.

Tài liệu lịch sử: [báo cáo v1.0.1](docs/REGRESSION_REPORT.md), [báo cáo v1.0](docs/TEST_REPORT.md), [checklist cũ](docs/MANUAL_TEST_CHECKLIST.md), [Cloud smoke v1.0 đã xác minh](docs/evidence/cloud_ci_runtime.md). Không dùng kết quả cũ để khẳng định dịch vụ thật v1.1 đã được nghiệm thu.

Không coi các ca SMTP/đăng ký-reset email thật, push tới thiết bị, tệp chat Cloud, Gemini bằng key thực là đã đạt chỉ vì test mô phỏng đạt. Không sử dụng dữ liệu thật riêng tư để thử provider miễn phí. Đây là đồ án học tập, không phải tư vấn dinh dưỡng hoặc bảo chứng an toàn thực phẩm.
