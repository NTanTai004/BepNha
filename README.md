# Bếp Nhà 🥬

**Xây dựng ứng dụng website quản lý thực phẩm và hỗ trợ đề xuất thực đơn thông minh**

**Phiên bản 1.10.1** · Tiếng Việt · Web responsive/PWA · React + Node.js + PostgreSQL

Bản 1.10.1: khi lưu công thức có nguyên liệu chưa có trong danh mục, bạn có thể kiểm tra tên, nhóm, lượng và đơn vị rồi tạo ngay trong công thức. Việc này không làm tăng tồn kho; chỉ nhập thực phẩm hoặc xác nhận mua mới tăng tồn kho.

Bếp Nhà là đồ án phát triển ứng dụng cho cá nhân và hộ gia đình nhằm quản lý thực phẩm đang có, giảm lãng phí do quên hạn sử dụng, lựa chọn món phù hợp với nguyên liệu và điều kiện nấu của lượt này, tổ chức thực đơn và mua sắm. Các thành viên có thể cùng dùng một kho và nhắn tin trong nhóm, trong khi hội thoại AI của mỗi tài khoản vẫn riêng biệt.

[Truy cập mã nguồn](https://github.com/NTanTai004/BepNha) · [Mã nguồn v1.5 đã kiểm thử](https://github.com/NTanTai004/BepNha/tree/81472f986ae65a7d5faca2e0b97e7ad6d812f1f8) · [Bản cập nhật v1.10](docs/V110_ASSISTANT.md) · [Bản cập nhật v1.9](docs/V19_AI_WORKFLOW.md) · [Bản cập nhật v1.8](docs/V18_UPDATE.md) · [Bản cập nhật v1.7](docs/V17_RECIPE_WEB_PERSONALIZATION.md) · [Bản cập nhật v1.6](docs/V16_CHAT_UPDATE.md) · [GitHub Actions](https://github.com/NTanTai004/BepNha/actions)

## 1. Chức năng chính

| Chức năng | Mô tả |
|---|---|
| Tài khoản và không gian | Đăng ký, đăng nhập, xác minh/khôi phục mật khẩu bằng Supabase Auth. Sở hữu tối đa một không gian đang hoạt động, có thể tham gia các kho khác theo mã mời. Chuyển kho cá nhân thành kho gia đình mà giữ nguyên dữ liệu. |
| Quản lý kho | Nhập nhanh nhiều thực phẩm, tạo tên/ảnh minh họa riêng, ghi lượng chính xác hoặc ước tính, vị trí bảo quản, hạn trên nhãn hoặc mốc tham khảo. Nháp phải được xác nhận mới tăng tồn kho. Sửa số lượng còn lại về 0; khi hết hạn trên nhãn, có cảnh báo và xác nhận loại bỏ trước khi giảm tồn kho. |
| Gợi ý món và công thức | Xếp hạng công thức đã lưu theo nguyên liệu, số phần, hạn dùng, mục tiêu và điều kiện nấu hiện tại; loại món có thành phần cần kiêng, đưa thành phần chưa rõ vào danh sách cần kiểm tra. Tạo/sửa thủ công hoặc nhập nháp qua URL HTTPS có Recipe JSON-LD công khai. |
| Thực đơn và mua sắm | Lập lịch theo tối nay, ngày mai, ngày/bữa cụ thể, cả tuần hoặc 1–7 ngày tùy chọn. Xem dự kiến đủ/thiếu nguyên liệu, sửa và lưu nháp, kích hoạt thực đơn, chuyển phần thiếu thành checklist mua sắm. |
| Xác nhận nấu | Điều chỉnh lượng thực tế trước khi xác nhận. Trừ kho theo FEFO (ưu tiên lô hết hạn sớm nhất đủ điều kiện); lưu lịch sử nhập/xuất và chống ghi trùng. |
| Trợ lý Bếp Nhà | Ollama chạy tại chỗ trả lời câu hỏi thông thường đa chủ đề và nấu ăn, không chuyển sang kho nếu không liên quan; tạo tối đa 3 bản nháp công thức độc lập mỗi lượt, có thể tạo bản nháp công thức theo yêu cầu rõ ràng. Tìm công thức Internet qua API TheMealDB kèm nguồn (ngay khi kho trống); phân biệt câu hỏi nhiều ý tưởng với một bản nháp; lọc món chay theo lượt, trả lời kiến thức nấu ăn không nhất thiết dựa vào kho và tra cứu theo tên/phương pháp chế biến. Có thể chọn từng món từ nguồn đã tìm để soạn nháp đúng món; phần kiểm tra điều kiện nấu/kho được thu gọn. Chủ hội thoại có thể xác nhận xóa khỏi lịch sử riêng; kiểm tra, sửa và xác nhận lưu trước khi công thức được sử dụng trong gợi ý. |
| Gia đình và cá nhân hóa | Nhắn tin qua Socket.IO, tin nhắn chỉ hiển thị từ đợt tham gia hiện tại; người gửi có thể xác nhận thu hồi tin của chính họ (không thu hồi tin của người khác). Dashboard tùy biến widget, thống kê tồn kho và thực phẩm đã loại bỏ (lý do, lượng, ngày giờ, chi phí nếu biết), cảnh báo và thiết lập cá nhân. |
| Trải nghiệm đa thiết bị | Một giao diện responsive cho desktop, điện thoại và tablet; PWA cache tài nguyên tĩnh, không cache dữ liệu riêng/tokens. |

Chủ kho có thể xác nhận xóa logic không gian đang hoạt động; các thành viên mất quyền truy cập và mã mời bị thu hồi. Dữ liệu lịch sử được giữ trong CSDL, không có nút khôi phục trong giao diện. Không tự xóa hoặc gộp các kho cũ.

**Phạm vi v1.5:** nhập nhanh kho là thủ công; quét hóa đơn, mã vạch và ảnh thực phẩm đã rút khỏi luồng nhập kho. Nhập công thức bằng OCR ảnh và dán văn bản cũng ngừng hỗ trợ; giữ nhập thủ công và URL có cấu trúc. Không có luồng quản trị toàn hệ thống cho người dùng cuối.

## 2. Công nghệ và kiến trúc

| Thành phần | Công nghệ |
|---|---|
| Frontend | React 19, TypeScript, Vite, PWA |
| Backend | Node.js ≥ 22.18, Express REST API, Zod, Socket.IO |
| Xác thực | Supabase Auth (email/mật khẩu) |
| Cơ sở dữ liệu thật | PostgreSQL trên Supabase, schema riêng `bep_nha`, 46 bảng bật RLS |
| Demo và kiểm thử | PGlite cô lập; Node test, Playwright/Chromium, PostgreSQL native, GitHub Actions |
| AI cục bộ | Ollama, Qwen3 4B Instruct; backend kiểm tra kết quả theo nghiệp vụ |

```text
React / PWA  ── HTTPS khi triển khai ──> Express REST + Socket.IO
   └── Supabase Auth                     ├── PostgreSQL / bep_nha (TLS)
                                        └── Ollama / 127.0.0.1:11434
```

Ứng dụng kết nối PostgreSQL qua backend có quyền hạn chế, không dùng Supabase Data API để đọc/ghi kho trực tiếp. Backend kiểm tra quyền thành viên, chủ kho và quyền đọc riêng theo người dùng. AI không có quyền truy cập SQL trực tiếp hoặc tự thực hiện thay đổi. Kết quả dự kiến thực đơn không giữ chỗ/trừ nguyên liệu; chỉ xác nhận nhập kho, mua hàng hoặc nấu mới ghi nhận tương ứng.

```text
src/         Giao diện React, biểu mẫu, gọi API
server/      REST, Auth, nghiệp vụ, AI, realtime, worker
database/    Schema, hàm SQL, migration, kiểm thử SQL
public/      PWA manifest, service worker, hình ảnh
scripts/     Chuẩn bị tài nguyên, kiểm tra cấu hình/model
tests/       Kiểm thử unit, API, SQL, trình duyệt, hồi quy
docs/        Hướng dẫn kỹ thuật và báo cáo kiểm thử
```

## 3. Chuẩn bị chạy

- [Node.js](https://nodejs.org/) phiên bản **22.18 trở lên**, npm; khuyến nghị Node.js 24.
- Chrome/Edge hoặc trình duyệt hiện đại; Git là tùy chọn nếu tải ZIP.
- Chỉ cần Ollama nếu muốn AI sinh văn bản. Demo cơ bản và thuật toán gợi ý vẫn chạy khi chưa có AI.
- Chỉ cần tài khoản Supabase và CSDL nếu muốn chạy với dữ liệu thật.

Tải source đầy đủ từ [ZIP nhánh main](https://github.com/NTanTai004/BepNha/archive/refs/heads/main.zip), hoặc:

```powershell
git clone https://github.com/NTanTai004/BepNha.git
cd BepNha
```

Mở thư mục chứa **package.json** và **package-lock.json** trong VS Code. Nếu tải ZIP, kiểm tra thư mục lồng nhau sau khi giải nén.

```powershell
node -v
npm.cmd -v
Test-Path package.json
Test-Path package-lock.json
node -p "require('./package.json').version"
npm.cmd ci
npm.cmd run build
```

Hai lệnh Test-Path phải trả `True` và phiên bản báo `1.10.1`. Lần sau không cần cài/build lại nếu mã nguồn và dependencies không đổi. Trên Linux/macOS dùng `npm` thay cho `npm.cmd`.

## 4. Cách 1 — Chạy demo độc lập (khuyến nghị giảng viên)

Chế độ này **không cần CSDL thật, API key, Ollama hoặc PostgreSQL cài riêng**. Dùng thư mục mã nguồn sạch, không chép file .env chứa cấu hình riêng của tác giả. Sau bước chuẩn bị, tại PowerShell:

```powershell
$env:BEPNHA_LOCAL_DEMO='1'
$env:NODE_ENV='development'
$env:HOST='127.0.0.1'
$env:GEMINI_TEST_MODE='0'
$env:OLLAMA_ENABLED='0'
npm.cmd start
```

Trên Linux/macOS tương đương:

```bash
BEPNHA_LOCAL_DEMO=1 NODE_ENV=development HOST=127.0.0.1 GEMINI_TEST_MODE=0 OLLAMA_ENABLED=0 npm start
```

1. Mở [http://127.0.0.1:3000](http://127.0.0.1:3000), chọn tài khoản demo có sẵn.
2. Từ kho thực phẩm, chọn Nhập nhanh, thêm nguyên liệu giả lập rồi xác nhận.
3. Thử Gợi ý món hoặc Thực đơn → Gợi ý kế hoạch → Tối nay/Ngày mai; lưu nháp, tạo checklist mua sắm.
4. Chọn bữa đã kích hoạt, sửa lượng thực tế và xác nhận đã nấu để kiểm tra tồn kho.
5. Mở [http://127.0.0.1:3000/api/health](http://127.0.0.1:3000/api/health); mong đợi `{"status":"ok","database":"local-test"}`.

Demo dùng CSDL trong bộ nhớ và tài khoản giả lập, dữ liệu CSDL mất khi dừng server. Demo chỉ bind loopback, không đưa ra Internet hoặc dùng chế độ production. Nhấn **Ctrl+C** để dừng. Đóng terminal demo trước khi chạy với kho thật.

## 5. Cách 2 — Chạy với Supabase thật

### 5.1. Chuẩn bị cơ sở dữ liệu

Mở [Supabase Dashboard](https://supabase.com/dashboard/projects), chọn dự án do bạn sở hữu. Dùng SQL Editor với quyền thực hiện migration.

| Trạng thái CSDL | File SQL cần áp dụng theo thứ tự |
|---|---|
| Dự án mới, chưa có schema Bếp Nhà | `01_schema.sql`, `02_functions.sql`, `03_supabase.sql`, `04_catalog_seed.sql`, `06_verified_storage_reference.sql`, `07_v11_recipes.sql`, `08_v11_food_images.sql`, `09_v11_household.sql`, `10_v11_schema_ready.sql`, `11_v12_dietary_groups.sql`, `12_v15_spaces.sql`, `13_v15_ai_archive.sql`, `14_v15_chat_recall.sql` |
| Đã ở v1.0/v1.0.1 | Các migration 07–14. Có thể dùng `upgrade_v11_guarded.sql` thay 07–10, sau đó chạy 11–14. |
| Đã ở v1.1 | Migration 11–14. |
| Đã ở v1.2–v1.4 | Migration 12–14. |
| Đã có schema v1.5 | Chỉ migration 13 và 14. |
| Đã có cập nhật v1.6–v1.8 | Kiểm tra marker, không cần chạy lại. |

Toàn bộ SQL nằm trong [database/](database/). Với dự án mới, có thể chạy `05_cloud_smoke.sql` (SELECT-only) ngay sau 04 và trước 06/dữ liệu người dùng để kiểm tra fresh install. **Không chạy `90_demo_seed.sql` trên Cloud.** Sao lưu trước khi nâng cấp. Migration 12 không tự xóa/gộp kho hay trừ tồn kho.

Kiểm tra schema hiện tại (SQL Editor):

```sql
SELECT bep_nha.schema_version_v15() AS baseline,
       bep_nha.schema_chat_recall_v15() AS chat_version,
       to_regprocedure('bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean)') IS NOT NULL AS ai_archive;
```

Kết quả v1.6: baseline `15`, chat_version `14`, ai_archive `true`. Nếu đã nâng cấp đúng bản thì không cần chạy lại. Migration 13–14 thêm hàm và cột thu hồi; không tự xóa lịch sử hiện có.

Thiết lập một login PostgreSQL dành riêng cho backend, kế thừa nhóm quyền `bep_nha_backend`, không superuser, không BYPASSRLS và không đồng thời kế thừa quyền worker. Worker tùy chọn dùng login khác, chỉ kế thừa `bep_nha_worker`. Không dùng tài khoản `postgres` hay service-role key chạy app. Giữ Data API tắt. Chi tiết: [Cloud Database](docs/CLOUD_DATABASE.md), [Quản lý không gian](docs/V15_SPACES.md).

### 5.2. Tạo cấu hình .env riêng

Nếu chưa có .env, tạo từ template:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Mở **.env** (không sửa .env.example). Điền cấu hình riêng của dự án:

```dotenv
PORT=3000
HOST=127.0.0.1
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<publishable-or-legacy-anon-key>
DATABASE_URL=postgresql://<limited-role>.<project-ref>:<encoded-password>@<pooler-host>:5432/postgres
DATABASE_CA_FILE=./supabase-ca.crt
GEMINI_TEST_MODE=0
OLLAMA_ENABLED=0
```

- Chọn Project URL và **publishable/legacy anon key** trong Supabase.
- Mục Connect → Session pooler: lấy host thật, cổng **5432**, thay user bằng login hạn chế đã tạo. Percent-encode ký tự đặc biệt của mật khẩu khi đặt trong URL.
- Tải chứng thư CA chính thức từ Database Settings của dự án, lưu tại `supabase-ca.crt` trong thư mục project. TLS luôn bật kiểm chứng chứng thư; không dùng cách bỏ qua xác minh để sửa lỗi.
- Trong Authentication → URL Configuration, cấu hình Site URL và Redirect URL cho origin `http://127.0.0.1:3000` khi chạy local. Email xác minh/khôi phục thật cần SMTP phù hợp; loopback không thể truy cập từ thiết bị khác.

Nếu trình duyệt không gọi được Supabase Auth nhưng máy chủ localhost kết nối được, có thể thêm `AUTH_LOCAL_RELAY=1` rồi khởi động lại. Relay chỉ hoạt động ở loopback, giữ Supabase Auth và xác minh TLS. Chạy `node scripts/check-auth-connection.mjs` để chẩn đoán.

File .env, mật khẩu SQL, key AI và dữ liệu riêng không đưa lên GitHub, không chia sẻ trong ảnh/chat. Các biến môi trường đã có trong terminal có thể ưu tiên hơn .env; sửa cấu hình rồi khởi động lại server.

### 5.3. Khởi động

Mở terminal mới tại project để tránh biến của demo; chạy:

```powershell
Remove-Item Env:BEPNHA_LOCAL_DEMO -ErrorAction SilentlyContinue
Remove-Item Env:LOCAL_TEST_MODE -ErrorAction SilentlyContinue
Remove-Item Env:GEMINI_TEST_MODE -ErrorAction SilentlyContinue
Remove-Item Env:OLLAMA_ENABLED -ErrorAction SilentlyContinue
npm.cmd run check:config
npm.cmd start
```

Nếu có cấu hình demo trong .env thì bỏ các dòng BEPNHA_LOCAL_DEMO/LOCAL_TEST_MODE. Mở [http://127.0.0.1:3000/api/health](http://127.0.0.1:3000/api/health) để kiểm tra `{"status":"ok","database":"supabase"}`, rồi mở trang chính và đăng nhập bằng tài khoản của bạn. Đây là địa chỉ trên máy chạy server, không phải website đã deploy công khai.

`check:config` kiểm tra hình thức và không in bí mật; kết nối thực được xác nhận bằng health endpoint. Thông báo định kỳ và Web Push cần cấu hình riêng worker, VAPID và quyền trình duyệt; ảnh tin nhắn có thể cần bucket private hoặc nơi lưu private. Xem [Cloud Database](docs/CLOUD_DATABASE.md) và [.env.example](.env.example).

## 6. Bật AI cục bộ với Ollama (không cần API key)

AI chạy trên **máy đang chạy backend Node.js**, không phải trên trình duyệt điện thoại. Không tính phí API của model local, nhưng cần đủ dung lượng đĩa, RAM/CPU/GPU. Chế độ kho Supabase thật **không gọi Gemini**; Gemini chỉ dành cho local demo tổng hợp có cấu hình phù hợp ([hướng dẫn riêng](docs/GEMINI_DEVELOPER_TEST.md)).

1. Cài [Ollama cho Windows](https://ollama.com/download/windows) chính thức. Mở PowerShell mới, thử `ollama --version`. Nếu lệnh chưa được nhận diện nhưng ứng dụng đã cài ở đường dẫn mặc định, thực hiện:

   ```powershell
   $env:Path += ";$env:LOCALAPPDATA\Programs\Ollama"
   ollama --version
   ```

2. Quit Ollama ở khay hệ thống nếu ứng dụng tự chạy nền. Mở terminal riêng để khởi động chế độ local-only:

   ```powershell
   $env:OLLAMA_NO_CLOUD='1'
   $env:OLLAMA_HOST='127.0.0.1:11434'
   ollama serve
   ```

   Giữ cửa sổ này mở; kiểm tra log báo cloud disabled. Không mở cổng 11434 ra mạng. Nếu báo cổng đã được dùng, thoát đúng tiến trình Ollama đang chạy rồi thử lại.

3. Trong terminal thứ hai, tải model một lần:

   ```powershell
   ollama pull qwen3:4b-instruct
   ollama list
   ```

   Model khoảng 2,5 GB; có thể chọn `qwen2.5:1.5b` (~986 MB) nếu máy yếu, tải đúng model và chỉnh tên bên dưới. Dung lượng tải không đồng nghĩa với RAM yêu cầu.

4. Dừng server Bếp Nhà nếu đang chạy. Sửa các dòng tương ứng trong .env, không tạo dòng trùng:

   ```dotenv
   OLLAMA_ENABLED=1
   OLLAMA_NO_CLOUD=1
   OLLAMA_MODEL=qwen3:4b-instruct
   GEMINI_TEST_MODE=0
   ```

   Biến trong .env chỉ cấu hình app, **không tự tắt cloud của tiến trình Ollama**. Luôn thực hiện bước 2 trước khi bật AI. Kiểm tra model bằng dữ liệu giả lập, không dùng CSDL:

   ```powershell
   Remove-Item Env:OLLAMA_ENABLED -ErrorAction SilentlyContinue
   npm.cmd run test:ollama:live
   ```

   Sau khi nhận "Ollama: sinh văn bản cục bộ thành công", chạy Bếp Nhà theo mục 5.3. Nếu muốn demo độc lập nhưng bật AI, làm mục 4 và thay `$env:OLLAMA_ENABLED='1'` đồng thời đặt `$env:OLLAMA_NO_CLOUD='1'` và `$env:OLLAMA_MODEL='qwen3:4b-instruct'` (vẫn giữ Gemini test mode tắt).

5. Kiểm tra cấu hình đang chạy mà không in bí mật, ở terminal khác:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/api/config |
     Select-Object dataSource,chatProvider,ollamaStatus,ollamaModel,geminiStatus
   ```

   Với kho thật và AI local bật, mong đợi `dataSource=supabase`, `chatProvider=ollama`, `ollamaStatus=ready`. Ready chỉ là trạng thái cấu hình; smoke và tin nhắn thành công mới xác nhận model sinh được văn bản.

Mở trợ lý Bếp Nhà, thử hỏi về nguyên liệu hiện có. Xem nhãn **AI cục bộ · gợi ý tham khảo**. Lượt đầu có thể cần thời gian nạp model (giới hạn 120 giây). Lỗi, timeout, chưa có model hoặc tắt AI sẽ trả kết quả thuật toán cùng lý do. Không tự chuyển sang Gemini trong kho thật.

Khi muốn tạo công thức mới, hãy yêu cầu rõ ràng; ví dụ "Tạo công thức mới từ gạo và cà rốt cho 2 phần". Kiểm tra nguyên liệu, lượng, bước nấu và phạm vi **Riêng tư/Cùng kho**, rồi mới nhấn Lưu công thức. Hội thoại và bản nháp vẫn riêng tư, nhưng công thức lưu ở phạm vi Cùng kho có thể được đọc bởi thành viên đủ quyền. Mục tiêu Không mua thêm đòi mọi nguyên liệu cần thiết phải có đủ lượng chắc chắn, kể cả nước/gia vị cần dùng. AI không bảo đảm an toàn thực phẩm hoặc dị ứng; luôn kiểm tra thực tế.

**Tắt/mở lại:** Ctrl+C trong terminal Node, sau đó Ctrl+C trong terminal Ollama. Lần sau chỉ khởi động lại Ollama cloud-off và `npm.cmd start` từ đúng thư mục; không cần tải lại model hay build lại nếu source không đổi. Tắt AI nhưng giữ app: dùng nút Tắt AI hoặc đặt `OLLAMA_ENABLED=0` rồi khởi động lại app.

### 6.1. Tra cứu công thức Internet và hội thoại tự do
Trong trợ lý Bếp Nhà, chọn Nguồn: Internet hoặc để Tự động và hỏi rõ công thức ngoài kho/trên Internet. Ví dụ: “Tìm phở bò trên Internet”, “Gợi ý món chay ngoài kho”. Backend dùng [API TheMealDB](https://www.themealdb.com/api.php) với key thử nghiệm miễn phí dành cho đồ án/chạy học tập cục bộ, không phải Google Search toàn Web. Không gửi lời trò chuyện thô, thông tin tài khoản hay dữ liệu kho lên API; chỉ gửi từ khóa món/nhóm ẩm thực trong danh sách công khai. Từ v1.10, không đọc hoặc áp dụng hồ sơ khẩu vị riêng của tài khoản. Chỉ áp dụng điều kiện trong lượt hỏi hiện tại. Chỉ hiển thị liên kết nguồn được truy xuất thật, không tạo URL từ văn bản AI. Với yêu cầu tìm công thức mà nguồn thiếu kết quả, trợ lý cố gắng soạn bản nháp đúng món bằng AI cục bộ hoặc mẫu tham khảo được ghi nhãn rõ; không bịa nguồn. Nếu không thể làm được, thông báo giới hạn cụ thể. Tên và nguyên liệu nguồn được giữ nguyên văn. Không tự lưu công thức, lên thực đơn, tạo danh sách mua hay trừ kho; không coi kết quả là đã kiểm tra tồn kho. Không áp dụng key học tập cho sản phẩm thương mại/phát hành app store; xem điều khoản nhà cung cấp. Để tắt tra cứu Internet đặt RECIPE_WEB_ENABLED=0. Không cần thêm key hoặc nâng cấp cho bản demo localhost. Kiểm thử kết nối nguồn bằng npm.cmd run test:recipe-web:live (dữ liệu công khai, không dùng CSDL).
 
**Hỏi tự nhiên:** câu hỏi thực đơn chung, cách nấu và kiến thức thông thường mặc định dùng kiến thức mô hình, không đọc tồn kho; chỉ truy vấn kho khi người dùng cần dữ liệu thực tế. Không có hồ sơ khẩu vị cá nhân trong giao diện. Dữ liệu cũ được giữ nguyên nhưng không còn được ứng dụng sử dụng.

## 7. Xử lý lỗi nhanh

| Lỗi / dấu hiệu | Cách xử lý |
|---|---|
| `npm ci` EUSAGE, ENOENT package.json | Kiểm tra thư mục chứa package.json và package-lock.json, tránh đứng ở thư mục ZIP bên ngoài. |
| Node cũ | Cài Node.js ≥22.18; mở terminal mới. |
| `CHAT_SCHEMA_REQUIRED` | Nếu đã schema v1.5, chạy migration 13 và 14, không chạy lại 01–12. |
| `SCHEMA_V15_REQUIRED` | Kiểm tra schema marker và thứ tự migration; không chạy lại toàn bộ CSDL đang có. |
| `ENOTFOUND`, `28P01` | Kiểm tra Session pooler host, restricted login và mật khẩu đã mã hóa ký tự đặc biệt. |
| `SELF_SIGNED_CERT_IN_CHAIN` | Tải đúng CA chính thức, đặt DATABASE_CA_FILE; không tắt TLS. |
| `ollama` is not recognized | Mở lại terminal hoặc bổ sung PATH như mục 6. |
| `bind ... 11434` | Thoát Ollama ở khay hệ thống trước khi chạy cloud-off bằng terminal. |
| Chat không sinh văn bản | Kiểm tra model đã tải, Ollama còn chạy, đúng 3 biến OLLAMA và nhãn fallback; chạy smoke. |
| URL công thức không đọc được | Chỉ hỗ trợ trang công khai có Recipe JSON-LD; sửa nháp hoặc nhập thủ công. |
| Email đăng ký/đặt lại không đến | Kiểm tra SMTP và Redirect URL; không tắt xác minh toàn hệ thống. |
| Thấy giao diện cũ | Ctrl+F5, kiểm tra đúng version và build lại khi source thay đổi. |

## 8. Kiểm thử và tài liệu

Kết quả v1.5 trên mã nguồn phát hành: **344/344 ca/nhóm tự động tại máy thử nghiệm + 3 nhóm FEFO đồng thời trên CI**, GitHub Actions 4/4 jobs thành công. Riêng smoke Ollama thật kiểm tra sinh văn bản, kết nối HTTP/SQL cô lập, từ chối bản nháp thiếu nguyên liệu và lưu bản nháp hợp lệ mà không trừ kho. Xem chi tiết và giới hạn trong [báo cáo kiểm thử v1.5](docs/V15_TEST_REPORT.md).

Chạy lại các bộ kiểm thử với dữ liệu giả lập (không dùng tài khoản/kho thật):

```powershell
npm.cmd test
npm.cmd run test:db
npm.cmd run test:http
npm.cmd run test:realtime
npm.cmd run test:regression
npm.cmd run test:upgrade
node tests/pantry-v11-http.mjs
npm.cmd run test:v11
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
npm.cmd run test:e2e:v11
npm.cmd run test:mobile
npm.cmd run test:auth-ui
node tests/v15-ollama-browser.mjs
node tests/v15-spaces-browser.mjs
node tests/v15-plan-browser.mjs
npm.cmd run test:e2e:v16
npm.cmd run test:e2e:v17
npm.cmd run test:e2e:v18
npm.cmd run test:e2e:v19
```

Kiểm thử kết hợp model Ollama thật, HTTP và SQL cô lập (tùy chọn, cần Ollama local đang chạy):

```powershell
$env:OLLAMA_NO_CLOUD='1'
$env:OLLAMA_MODEL='qwen3:4b-instruct'
npm.cmd run test:ollama:demo
```

Bộ test này không đọc .env thật. Không nhầm test mock/provider với độ chính xác tổng quát của AI, test Chromium với xác minh trên điện thoại vật lý, hay Auth fixture với email thật. Push tới thiết bị, SMTP, Cloud Storage và PWA vật lý cần nghiệm thu riêng.

| Tài liệu | Nội dung |
|---|---|
| [Cập nhật v1.8](docs/V18_UPDATE.md) | Sửa số lượng, loại bỏ, thống kê lãng phí và AI đúng ngữ cảnh |
| [Cập nhật v1.7](docs/V17_RECIPE_WEB_PERSONALIZATION.md) | Tra cứu công thức Internet có nguồn, khẩu vị theo người ăn, kiểm thử |
| [Cập nhật v1.6](docs/V16_CHAT_UPDATE.md) | Chat AI, thu hồi tin, migration 13–14, kiểm thử |
| [Nâng cấp Windows v1.4 → v1.5](docs/V15_UPGRADE_WINDOWS.md) | ZIP cập nhật, migration và quy trình khởi động |
| [Ollama local](docs/OLLAMA_LOCAL_AI.md) | Model, cấu hình, kiểm thử và bảo mật |
| [Bản nháp công thức AI](docs/V15_AI_RECIPE_DRAFT.md) | Quy tắc kiểm tra và xác nhận lưu |
| [Nhập công thức từ URL](docs/V15_RECIPE_IMPORT.md) | Phạm vi và điều kiện hỗ trợ |
| [Kế hoạch theo thời điểm](docs/V15_PLAN_TIMING.md) | Lịch, dự kiến tồn kho và kiểm thử |
| [Quản lý không gian](docs/V15_SPACES.md) | Quyền sở hữu, xóa logic và migration |
| [Supabase Cloud](docs/CLOUD_DATABASE.md) | Cấu hình kết nối và minh chứng theo từng phiên bản |
| [GitHub Actions v1.5](https://github.com/NTanTai004/BepNha/actions/runs/52484156354) | Kết quả CI đúng mã nguồn phát hành |

> Đây là đồ án học tập, không phải dịch vụ thương mại hoặc tư vấn an toàn thực phẩm. Mốc bảo quản tham khảo không thay thế hạn trên nhãn; gợi ý món và AI chỉ hỗ trợ quyết định. Người dùng chịu trách nhiệm kiểm tra, xác nhận trước khi ghi dữ liệu thực.
