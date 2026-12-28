# Bếp Nhà v1.1 — ma trận nghiệm thu toàn bộ chức năng

Ngày lập: 28/12/2026. Tài liệu này là **kế hoạch nghiệm thu**, không tự động khẳng định PASS. Chỉ điền kết quả, SHA và môi trường đã chạy thật; giữ các ca FAIL và nguyên nhân/sửa/rerun. Bản v1.0.1 đã có 197/197 ca/nhóm CI đạt nhưng người dùng phát hiện lỗ hổng bao phủ trên Windows: test công thức tạo tay không tương đương test tất cả công thức có sẵn; demo dùng Auth giả lập, không kiểm thử luồng đăng ký email thật; một mẫu OCR/barcode/ảnh không đại diện độ chính xác trên thiết bị khác.

## Cổng phát hành

1. Xác nhận đúng bản mã nguồn: đối chiếu ZIP local đã gửi với commit gốc (bỏ khác biệt CRLF); không đọc/chuyển bất kỳ .env hoặc mật khẩu nào. Ghi SHA bản ứng viên và các migration.
2. Trong DB cô lập: cài sạch migration, thử nâng cấp từ v1.0.1 có sẵn chuỗi lịch sử (stock ledger, bữa đã nấu, recipe share, chat cũ và AI riêng). Migrations không xóa dữ liệu người dùng và có kiểm thử áp dụng lần 2 an toàn hoặc báo rõ migration một lần. Không dùng DB Cloud thật trong test fixture.
3. Build TypeScript / Vite thành công. Chạy unit, SQL, HTTP, native concurrency, native TLS/worker, Socket.IO, Chromium desktop/mobile. Đóng vòng FAIL → sửa → rerun nhóm liên quan → toàn bộ CI. Kiểm tra CI artifact ảnh và JSON.
4. Chạy bổ sung `node tests/v11-integration.mjs` trong DB local riêng. Ghi JSON qua biến môi trường `QA_V11_RESULTS`. Chạy đúng commit sẽ phát hành; kết quả baseline cũ không được cộng sang v1.1.
5. Kiểm tra không có secret/service role key, mật khẩu, dữ liệu riêng, .env hoặc ảnh người dùng trong thay đổi/GitHub artifact. Nếu phát hiện bất kỳ lộ bí mật hoặc sai quyền/người dùng, dừng phát hành.
6. Đánh giá trên thiết bị thật với tài khoản thử có email được phép; không đánh dấu PASS khi chỉ thử fixture. Nếu chưa có dịch vụ/key hoặc quota, ghi BLOCKED/NOT RUN; không thay thế bằng demo rồi báo live PASS.

## Các nhóm chức năng cần nghiệm thu tự động và bằng tay

| Mã | Phạm vi | Test/hành vi bắt buộc | Tiêu chuẩn đạt |
|---|---|---|---|
| V11-A01 | Auth + profile | Demo cô lập; live `/api/health` trả supabase; Auth không token/token sai/chưa xác minh; profile tạo tự động; logout, expire, refresh | Không giả đăng nhập live; 401 phân loại đúng; không tạo profile trùng khi reload; API không lộ khóa bí mật |
| V11-A02 | Thiết lập Windows | Giải nén đúng thư mục, Node, npm ci, build; không dùng .env.example trên runtime; kiểm tra host/URL và CA config không lộ password | Log rõ lỗi mẫu URL, key sai, TLS; không tắt chứng thư; DB trực tiếp dùng hạn chế |
| V11-A03 | Đăng ký/reset hosted | hòm thư được phép nhận; link đúng origin (localhost khác 127.0.0.1); ghi quota thực tế; thử chưa/đã xác minh, reset mật khẩu | Link mở đúng màn hình, qua xác minh mới login, mật khẩu cũ thất bại; account do quản trị dashboard tạo không thay thế test email |
| V11-H01 | Tạo nhóm từ bếp cá nhân | A nhập lô, tạo công thức/meal, ghi lịch sử; chuyển thành nhóm với xác nhận; thử submit lại/thử B chuyển của A; refresh | **Cùng space_id**, giữ lô/ảnh/location/ledger/meal, không tạo lại bếp cá nhân do ensure_profile; đúng 1 chat room; retry không nhân bản; unauthorized 403 |
| V11-H02 | Chia sẻ/thoát nhóm | Mời B bằng token, B join, role member/owner/viewer, thu hồi, rejoin; người ngoài truy cập ID | Các vai trò đúng, người ngoài không thấy dữ liệu; B chỉ thấy tin kể từ joined_at mới nhất, kể cả attachment/reply/reaction/pin/share/unread và realtime |
| V11-H03 | Cá nhân hóa, chọn nhiều | cấu hình món/nguyên liệu thích/không thích/tránh/dị ứng nhiều cùng lần; một nguyên liệu/food ID không hợp lệ; chọn nhiều người ăn | Lưu đúng từng mục, không sửa prefs người khác; batch sai rollback; tránh/dị ứng tác động filter; đổi widget, theme, timezone giữ cá nhân |
| V11-H04 | Loại bỏ admin toàn cục | mở nav/settings ở user thường và fixture admin cũ; thử API admin và mutation generic | Không còn UI quản trị hệ thống; API không cấp truy cập riêng tư hoặc ưu tiên admin cũ; owner chỉ quản lý nhóm |
| V11-I01 | Nhập nhanh tay | tạo/chọn thực phẩm, nhập 0.2kg và 150g gạo, g/ml/l/quả; ngày mua, hạn thật, mốc tham khảo tùy chọn, kho/vị trí mặc định, đơn vị tương thích | Thao tác ít bước, 350g; nil/sai/âm/cross-dimension không ghi; giữ estimated/actual và optional; không tự suy hạn |
| V11-I02 | Draft/confirm/ledger | lưu nháp, sửa/hủy, xác nhận, doubleclick/retry, stale revision, bulk invalid line, hết hạn | Chỉ confirm đổi kho đúng một lần; một dòng hỏng rollback cả batch; tồn không âm; loại bỏ hết hạn thật khỏi FEFO; reference chỉ gợi ý |
| V11-I03 | Ảnh món | upload ảnh PNG hợp lệ, đổi/xóa, category fallback; file giả mạo/mime sai/quá cỡ; user khác/đã rời truy cập | Ảnh gắn đúng food, private, có fallback, input lỗi không ghi; không truy cập chéo scope, không lưu ảnh người dùng vào GitHub |
| V11-I04 | Nhập tự động | phương thức quét nào xuất hiện phải có fixture + thử mục đích thực tế: receipt tiếng Việt, label/expiry, barcode phản hồi thật, camera quyền, ảnh đồ ăn ngoài danh mục; từ chối/lỗi mạng | Không giữ tính năng chỉ để có; mode chưa qua nghiệm thu không hiển thị như khả dụng; draft review mọi giá trị OCR, barcode không tự đoán HSD; ghi trạng thái ẩn/chưa đủ điều kiện |
| V11-R01 | Tất cả công thức hiển thị | gọi detail từng ID từ list/recommendation, áp dụng từng công thức mẫu thay thế sau seed migration; seed lỗi cũ không xuất hiện; trước/sau snapshot | Tất cả ID hợp lệ với API strict UUID; công thức có đủ nguyên liệu/steps; không xóa lịch sử bữa, không lỗi validation 422 ở recipe_id |
| V11-R02 | Tạo/sửa/xóa công thức | nhiều nguyên liệu định lượng+đơn vị, nhiều bước; owner/member edit, unauthorized/private access; xóa có bữa tham chiếu | Kiểm tra toàn bộ field, đơn vị chuẩn; cập nhật đúng version; lịch sử immutable và có thể xem; delete/archive không đánh mất bữa đã lưu |
| V11-R03 | Nhập công thức từ web | văn bản rõ/không rõ lượng, URL công khai hợp lệ/redirect/private IP/local/cloud metadata/size/time, ảnh OCR; tạo nguyên liệu mới; sửa nháp rồi lưu hoặc cancel | Tách đúng phần có thể xác định; thông báo thiếu/không rõ và cho sửa, không tự đoán hay tự lưu; URL security SSRF; website không cho đọc thì fallback dán text; giữ nguồn |
| V11-R04 | Gợi ý món | mục tiêu dùng sắp hết hạn/không mua thêm/nhanh/budget; đủ/ước tính/thiếu; nhiều người ăn, prefs và ngày; giá biết/không biết | Kết quả lấy đúng kho và ưu tiên FEFO; không cộng đơn vị khác, không đưa nguyên liệu dị ứng; budget biết giá mới có cost; thiếu thì phân biệt rõ |
| V11-M01 | Thực đơn ngày/tuần | CRUD plan + bữa sáng/trưa/tối, đổi khẩu phần, chọn nhiều người ăn, apply công thức, kế hoạch AI (nháp có thể sửa) | Recipe cần có ID hợp lệ; planned snapshot theo khẩu phần, chưa trừ kho; chỉnh sửa hợp lệ; historical không đổi |
| V11-M02 | Chuỗi công thức → meal → shopping → cook | 350g gạo; 2 bữa cần 250g mỗi bữa; shortage 150g; thực nấu 220g, còn 130g và shortage 120g; tạo checklist, tick rồi xác nhận mua 120g, còn 250g | FEFO chính xác, tick không tăng kho, thiếu thì rollback, idempotent, ledger và bữa đúng; test recipe mẫu và recipe người dùng |
| V11-N01 | Thống kê, thông báo | giao dịch theo ngày/tuần/tháng, số lượng theo dimension, giá biết/chưa biết; gần hạn, low threshold, meal reminder, quiet period, mute, dedupe | Không cộng g+ml+quả; user không thấy ngoài scope; in-app đúng; đăng ký push không bị lặp/chiếm endpoint; worker tranh việc chỉ 1 claim |
| V11-N02 | Push thật | VAPID + worker + HTTPS, permission, iOS Home Screen/PWA, reload/đổi tài khoản, revoke, opt-out | Có chứng cứ nhận trên thiết bị; không rò nội dung riêng; quota miễn phí phù hợp; nếu chưa config BLOCKED |
| V11-C01 | Chat gia đình | 2/3 actor: text tiếng Việt, hình ảnh, reply, reaction, pin/share recipe/meal/checklist, unread/realtime, duplicate, revoke/rejoin | Chỉ người đang là thành viên thấy; không có lịch sử trước joined_at; private images không public; viewer và outsider mutation bị 403 |
| V11-C02 | Trợ lý AI | opt-out, key thiếu, provider 429/timeout/invalid response, opt-in provider fixture; hỏi “nguyên liệu sắp hết hạn và món phù hợp”; hỏi tự do ngoài mẫu; hội thoại tiếp nối | Opt-out không gọi provider; status phân biệt algorithm/LLM; context chỉ kho đúng scope + số lượng/expiry/recipe/prefs tối thiểu; không gửi tên/email/ID/raw chat/secret; output văn bản an toàn, không tự thay kho |
| V11-C03 | Gemini thật | key miễn phí trên backend, kiểm tra điều khoản, user trưởng thành, dữ liệu thử tổng hợp; gửi câu hỏi thật với consent | provider=gemini và trả lời văn bản phù hợp; actual/ref/estimated tách rõ; so sánh tồn trước/sau; lỗi/quota được thông báo, không tính mock là live PASS |
| V11-U01 | Responsive/PWA | Chromium desktop và viewport 390px thật; navigation, floating +, AI state keyed scope; keyboard/focus, Escape, image/error/empty; cài iPhone/Android, offline/online | Không pageerror/tràn chữ ngang; modal giữ focus; đổi kho đúng; offline shell không cache API/token/chat; thiết bị thật riêng |
| V11-S01 | Bảo mật input/scoped access | malformed JSON, > payload max, UUID/role injection, category/image/path/URL SSRF, private SQL/Chat/AI denial, API headers secrets | Mã lỗi 4xx cụ thể không echo raw secret; tenant isolation; HTTPS/TLS verified; RLS không bị bỏ qua; browser anon không truy cập schema private |
| V11-S02 | Đồng thời và lỗi mạng | native PostgreSQL 2 connections trừ cùng lô; 2 worker claim; đổi mạng/cancel/retry, nhiều tab/thiết bị | không âm/trừ lặp, rollback, lease/attempt đúng; không giả thành công; revoke chặn thao tác tiếp |
| V11-D01 | Triển khai/khôi phục | migrations đọc kiểm thử upgrade, schema backup trước khi áp dụng, origin HTTPS, host outbound database, log/redact, free tier quotas | Không nâng gói; DB/auth không demo; hoàn thành health và ca live tương ứng, có phương án rollback migration theo thay đổi thực tế |

## Nghiệm thu trên máy thật: thứ tự tiết kiệm thời gian

Không yêu cầu quyền truy cập tài khoản thật, không đưa key hoặc password vào chat. Dùng dữ liệu thử trong kho/nhóm thử. Nếu thấy fail, gửi mã ca + trình duyệt + thông báo lỗi (đã che bí mật).

1. **M01/M02:** xác minh tài khoản ban đầu hoặc tạo *một* account thử auto-confirm để kiểm thử nghiệp vụ; ghi rõ account auto-confirm **không** nghiệm thu được gửi/đặt lại email. Hosted SMTP cần cấu hình/đúng quota và origin.
2. **M03:** trước khi thử nhiều tính năng, nhập 1 lô thử 100g gạo, restart server và kiểm tra lại. Sau đó làm V11-I01, V11-M02. Không cộng dữ liệu thử vào kho thật.
3. **M04:** tạo household từ kho cá nhân có lô, xác nhận chia sẻ; mời B và kiểm tra cùng kho/chat. Trước khi mời người khác dùng tài khoản thử và lưu ý dữ liệu kho đã được chia sẻ. Test cutoff khi B join, rời và vào lại.
4. **M05:** trải nghiệm điện thoại/Windows responsive, PWA trên HTTPS, riêng iOS/Android.
5. **M06/M07:** thử các mode tự động **đang xuất hiện** với hóa đơn nhiều mẫu, barcode thật, camera/ánh sáng; nếu v1.1 ẩn mode không đáng tin, ghi NOT AVAILABLE, không báo PASS.
6. **M08/M09:** thiết bị push và ảnh private; kiểm thử quyền, reload và thu hồi. Nếu dùng ảnh lưu ở DB riêng, kiểm tra ảnh qua app không công khai; nếu Storage riêng chưa config, không coi đã nghiệm thu Storage Cloud.
7. **M10:** Gemini thật; dùng synthetic data, người lớn, explicit opt-in; ghi provider và result, không ghi token/key. Nếu chưa cấu hình, BLOCKED.
8. **M11/M12:** test mất mạng/vào lại, email multi-device HTTPS, hạn mức free, triển khai nếu đã được phép. Repo public không đồng nghĩa có URL app deploy.

## Biên bản từng ca

Mỗi dòng gồm: mã ca; phiên bản/SHA; ngày/giờ; môi trường (isolated local/CI mock Auth/CI Chromium/native PostgreSQL/real Supabase/browser/physical device), thao tác; kết quả thực tế; PASS / FAIL / BLOCKED / NOT RUN / NOT AVAILABLE; link evidence đã che secret; lỗi và lần chạy lại. Không ghi pass cho ca có điều kiện chưa sẵn sàng hoặc ngầm coi test 197 của bản cũ đã qua ở v1.1.

Tham khảo phạm vi lịch sử: [REGRESSION_REPORT.md](REGRESSION_REPORT.md), [MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md). Đối chiếu sources chính thức trong các hướng dẫn đã lưu; không cần đăng ký dịch vụ trả phí.
