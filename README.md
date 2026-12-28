# Bếp Nhà 🥬

**Ứng dụng quản lý thực phẩm và hỗ trợ đề xuất thực đơn thông minh cho cá nhân, hộ gia đình.**

Một căn bếp chung, nơi mọi người biết đang có gì, nên dùng gì trước, hôm nay nấu món nào và cần mua thêm những gì. Giao diện tiếng Việt, mobile-first, phong cách gia đình ấm áp được xây dựng theo thiết kế v0.4.1 đã duyệt; cơ sở dữ liệu theo thiết kế kỹ thuật v0.5.

## Công nghệ và cấu trúc

- React 19 + TypeScript + Vite; responsive PWA, một mã nguồn desktop/điện thoại.
- Express REST (Node.js), Socket.IO; kiểm tra input bằng Zod. Frontend **không** trực tiếp đọc/ghi schema dữ liệu.
- Supabase Cloud PostgreSQL, schema riêng `bep_nha`, 46 bảng và 101 khóa ngoại. Auth email/mật khẩu, xác minh email và đặt lại mật khẩu qua Supabase Auth.
- Nhập thực phẩm hỗ trợ Tesseract.js (OCR tiếng Việt/Anh, asset cùng origin), ZXing + danh mục barcode/Open Food Facts, TensorFlow.js COCO-SSD nhận diện một số loại thực phẩm ngay trên thiết bị.
- Thuật toán xếp hạng món từ tồn kho, lượng cần theo khẩu phần, chi phí lô đã biết và mục tiêu; tùy chọn Gemini giải thích hội thoại và đề xuất công thức nháp khi có khóa/đồng ý gửi dữ liệu. Chế độ thuật toán chạy miễn phí mà không cần dịch vụ AI sinh văn bản.

```text
src/                    React/TypeScript: màn hình, forms, API client
server/                 Express + kiểm tra JWT; routes nghiệp vụ; worker; storage
  db.mjs                Pool PostgreSQL giới hạn quyền + PGlite cục bộ
  recommendations.mjs   Thuật toán chấm điểm/đủ-ước tính-thiếu
  routes.mjs            API v1, giao dịch nghiệp vụ
  worker.mjs            Nhắc hạn, dưới ngưỡng, thực đơn, fan-out thông báo
  storage.mjs           Tệp riêng và kiểm tra quyền tải xuống
public/                 Logo, manifest, service worker, ảnh minh họa
scripts/prepare-ocr.mjs Asset OCR tái tạo từ package-lock
scripts/prepare-photo.mjs Model COCO-SSD: tải bản đã ghim SHA-256 cho cùng origin
database/              Schema, hàm nghiệp vụ, dữ liệu tham chiếu, SQL tests
tests/                 Unit, HTTP, Socket.IO, browser, smoke tests
docs/                  Tài liệu kết nối, kiểm thử và nguồn tham khảo
```

## 1. Chạy thử độc lập (không cần tài khoản, không cần dữ liệu thật)

Yêu cầu Node.js từ 22.18, npm, trình duyệt. Clone repository; có thể dùng GitHub Codespaces (kiểm tra hạn mức miễn phí của tài khoản) hoặc máy cá nhân.

```bash
npm ci
npm run build
BEPNHA_LOCAL_DEMO=1 npm start
```

Mở <http://127.0.0.1:3000>. Chọn một trong ba tài khoản thử cục bộ, nhập các loại thực phẩm, mời thành viên bằng đúng email thử được hiển thị. Dữ liệu được ghi vào PostgreSQL/PGlite với overlay quyền thực, **không** phải dữ liệu Supabase Cloud; chế độ này tạo dữ liệu riêng trong bộ nhớ và sẽ mất khi khởi động lại. Chỉ cho phép máy chủ demo bind loopback; không dùng demo auth với DB thật hay tài khoản thật, không đặt `NODE_ENV=production` cho demo. Trên Windows PowerShell:

```powershell
$env:BEPNHA_LOCAL_DEMO = '1'
npm start
```

Để phát triển UI và API cùng lúc: `BEPNHA_LOCAL_DEMO=1 npm run dev`, mở cổng Vite 5173. `npm run build` tự chuẩn bị ngôn ngữ OCR từ npm, không cần gửi ảnh hóa đơn lên máy chủ để OCR. Không chạy riêng Vite khi API chưa chạy.

## 2. Chạy với Supabase Cloud

**Không chạy lại 01–04 trên dự án đã triển khai schema.** Các file migration là nguồn tái tạo DB từ project Supabase mới/chưa có schema `bep_nha`; xem [tài liệu kết nối Cloud](docs/CLOUD_DATABASE.md).

1. Kiểm tra Supabase đã chạy migrations `01_schema.sql`, `02_functions.sql`, `03_supabase.sql`, `04_catalog_seed.sql`; `06_verified_storage_reference.sql` bổ sung mốc tham khảo tùy điều kiện. `05_cloud_smoke.sql` dành cho cơ sở dữ liệu mới trước khi nạp dữ liệu riêng/06. Không chạy `90_demo_seed.sql` trên Cloud đang dùng thật.
2. Cấu hình riêng login backend và worker kế thừa đúng `bep_nha_backend` và `bep_nha_worker`. Không dùng mật khẩu quản trị hoặc cấp Data API/RPC public để đi đường tắt. Máy chạy backend cần outbound TCP tới PostgreSQL qua pooler/direct và HTTPS tới Supabase Auth. Pool sử dụng TLS với kiểm chứng chứng thư, giới hạn 3 kết nối mỗi vai trò. Tải CA chính thức của Supabase từ Database Settings và cấu hình `DATABASE_CA_FILE` nếu gặp lỗi chứng thư; không tắt kiểm tra TLS.
3. Copy `.env.example` thành `.env` riêng hoặc dùng secret variables của host. Đặt `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`; tùy chọn `WORKER_DATABASE_URL`. Không dùng `VITE_*` cho khóa bí mật. `SUPABASE_ANON_KEY` là publishable/anon cho Auth; không phải khóa quản trị. Server tự đọc `.env`, `.env.database`, `.env.local`; tất cả trừ `.env.example` bị Git ignore.
4. Kiểm tra URL Redirect và Site URL trong Supabase Auth theo địa chỉ web thật. Hosted email sender mặc định có giới hạn/người nhận thử nghiệm; thiết lập SMTP hợp lệ khi cần mở rộng. Không vô hiệu hóa xác minh email chỉ để qua kiểm thử. Chạy `npm ci`, `npm run build`, `npm start` với **không** có `BEPNHA_LOCAL_DEMO` hay `LOCAL_TEST_MODE`.
5. Mở `/api/health` để kiểm tra nguồn dữ liệu. Kỳ vọng `{"status":"ok","database":"supabase"}` khi ứng dụng thực sự kết nối. Nếu DB/Auth không khả dụng, server không tự chuyển sang demo. Đăng nhập bằng tài khoản đã xác minh email và kiểm tra nhập/xuất, kho chung, nhắc việc.

Trong Docker: `docker compose up --build` (chuẩn bị `.env` trước). Mặc định server local bind `127.0.0.1`; trên host đã có HTTPS/auth/proxy, đặt `HOST=0.0.0.0`, `NODE_ENV=production` và bật firewall/host phù hợp. Không publish server demo.

### Tích hợp tùy chọn

| Tích hợp | Không cấu hình | Khi cấu hình đúng |
|---|---|---|
| Gemini | Trợ lý dùng kết quả thuật toán theo mục tiêu/khẩu phần, không giả là LLM | `GEMINI_API_KEY`, `GEMINI_MODEL`; chỉ gửi câu hỏi + dữ liệu tối thiểu khi người dùng chọn cho phép; hỗ trợ bản nháp công thức cấu trúc đã kiểm tra danh mục/đơn vị/lượng. Không gửi lịch sử chat nhóm, không tự lưu |
| Tệp chat | Demo lưu tệp private cục bộ; Cloud tắt upload khi chưa có storage | Bucket Supabase Storage **private**, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_STORAGE_SERVICE_KEY` server-side; hoặc một thư mục máy chủ private có volume bền vững `STORAGE_DIRECTORY`. Ảnh chỉ qua API kiểm tra lại quyền hiện tại |
| Worker | Cảnh báo trong dashboard tính trực tiếp theo lô; lịch nhắc riêng chưa chạy nếu thiếu worker | `WORKER_DATABASE_URL`, worker mỗi phút tạo thông báo dedupe. Chat fan-out dùng hàm quyền, không đọc raw history |
| Web Push | Thông báo trong app (nếu worker chạy) | VAPID public/private + `VAPID_SUBJECT`, HTTPS/PWA, permission thiết bị. iOS tùy phiên bản và phải cài PWA; không tuyên bố đã nhận thông báo khi chưa thử thiết bị thật |

OCR có thể đọc sai dấu tiếng Việt, số, đơn vị; parser chỉ đề xuất trường rõ, tất cả dòng phải kiểm tra. Barcode thường chỉ chứa mã sản phẩm, không có hạn dùng lô. Có chế độ OCR nhãn riêng, chỉ đề xuất ngày đầy đủ đi sau HSD/EXP và cần xác nhận nhãn thật. Open Food Facts là nguồn cộng đồng; kết quả chỉ gợi ý tên/nhãn, không tự ghi kho. COCO-SSD dùng trọng số công khai đã ghim mã kiểm tra và tải cùng origin lúc build; ảnh xử lý trên thiết bị. Chỉ hỗ trợ một số nhóm như chuối, táo, cam, cà rốt, bánh; không có ước lượng khối lượng/hạn. [Nhận diện ảnh](docs/PHOTO_RECOGNITION.md).

## 3. Quy tắc nghiệp vụ đã bảo vệ

- Nháp nhập không tăng kho; xác nhận sau khi review, chống lặp bằng request UUID. Cùng món có thể có nhiều lô và ngày riêng.
- Lượng ước tính được phân biệt. Hạn thật ghi trên nhãn, mốc tham khảo, chưa rõ ngày được biểu diễn khác nhau; không quảng cáo mốc là hạn thật hoặc lời bảo đảm an toàn.
- FEFO ưu tiên lô đủ điều kiện có ngày sớm hơn. Chọn món, lập thực đơn, tick checklist không trừ/tăng kho. Chỉ xác nhận lượng dùng/mua thật mới chuyển tồn và ghi ledger bất biến. Không trừ một phần nếu thiếu.
- `no_purchase` là điều kiện chặt: chỉ hiển thị nhóm "đủ theo kho" khi từng nguyên liệu bắt buộc đủ lượng không dựa vào ước tính; món gần phù hợp được tách rõ. Lượng khả dụng được tính bằng cùng thuật toán cho lọc món và chat riêng.
- Nhà có owner/member/viewer; API kiểm tra quyền tài nguyên và khóa không gian khi ghi. Chat gia đình chỉ trả tin từ đợt tham gia hiện tại, kể cả ghim, phản hồi, ảnh tệp, reaction và unread. Socket.IO chỉ báo làm mới sau commit, không gửi nội dung tin nhắn; HTTP kiểm tra lại quyền.
- Các thống kê dựa trên giao dịch thật, nhóm đúng đơn vị, chi phí chỉ tính khoản biết giá. Không cộng g, ml và cái.
- Service worker chỉ lưu asset tĩnh và trang ngoại tuyến, không cache API, token, tin nhắn hay dữ liệu kho.

## 4. Kiểm thử

```bash
npm test                       # unit tests (OCR parser, barcode, ...)
npm run test:db                # SQL nghiệp vụ/quyền/constraints
nodetests/qa-http.mjs          # HTTP thực với SQL PGlite cô lập
nodetests/qa-realtime.mjs      # Socket.IO thực + auth test cô lập
npm run build                  # TypeScript + production bundle
npm run test:e2e               # Chromium/Playwright, xem yêu cầu trong báo cáo
npm run test:regression        # lỗi đã sửa: config key, JSON, Auth, push, worker
```

[Báo cáo hồi quy v1.0.1](docs/REGRESSION_REPORT.md) (197/197 ca/nhóm CI đạt) và [12 kịch bản cần nghiệm thu thực tế](docs/MANUAL_TEST_CHECKLIST.md). Xem [log CI](docs/evidence/v101_ci_results.md).

Bản vá v1.0.1: kiểm tra khóa Auth công khai trước khi khởi động, phản hồi JSON/401/413 rõ ràng, đăng ký push idempotent, khóa nhận công việc push đồng thời, giữ focus modal và cô lập trạng thái AI/nhập kho; không đổi schema.

[Ma trận nghiệm thu](docs/REVIEW_AND_ACCEPTANCE.md) và [báo cáo kiểm thử](docs/TEST_REPORT.md) ghi chi tiết kết quả thực tế, bằng chứng và các ca chưa chạy. **Kết nối trực tiếp đã được xác minh** qua [GitHub Actions Cloud smoke](https://github.com/NTanTai004/BepNha/actions/runs/52211490884): 10 PASS, 0 FAIL, 3 SKIP cho Auth/driver; Express non-demo trả `status=ok, database=supabase` qua pool PostgreSQL thật. Login/secret CI tạm đã thu hồi. Đây là kiểm tra kết nối chỉ đọc trên CI, không phải triển khai production, cũng không chứng minh toàn bộ luồng đăng nhập và nghiệp vụ Cloud. Xem [bằng chứng](docs/evidence/cloud_ci_runtime.md).

## 5. Giới hạn còn lại

Không trình bày sai môi trường thử là sản phẩm live. Tích hợp AI sinh văn bản, gửi email xác minh/reset cho người dùng thật ngoài danh sách thử, Web Push đến thiết bị thật và storage Cloud cần cấu hình của chủ dự án; chưa coi các bước đó là đã nghiệm thu. Quản trị nhóm, thực phẩm chung, công thức công khai và nguồn bảo quản có giao diện riêng cùng audit; không mở quyền xem kho riêng. Công thức tạo tay, gợi ý thuật toán, thực đơn nháp và trợ lý theo kho hoạt động không cần API key. Bản nháp công thức từ Gemini và lý giải AI có kiểm thử provider mô phỏng; vận chuyển API thật cần khóa miễn phí hợp lệ và chưa được nghiệm thu ngoài môi trường thử. Không tuyên bố có đánh giá dinh dưỡng hoặc xác nhận an toàn thực phẩm.

> Ứng dụng đồ án học tập. Chỉ mở rộng dữ liệu thật khi đảm bảo quyền truy cập, SMTP phù hợp, chính sách dữ liệu/retention và quota dịch vụ. Không commit bí mật, địa chỉ email cá nhân, tokens, các file `.env` hoặc dữ liệu kho thật vào GitHub public.
