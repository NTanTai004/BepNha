# Báo cáo rà soát, sửa lỗi và kiểm thử hồi quy Bếp Nhà v1.0.1

Ngày thực hiện: 28/12/2026 (ICT). Bản nguồn trước sửa: `385316561` (v1.0). Bản mã nguồn và kịch bản đã nghiệm thu: `809dd2c159952b896c75c67be9e0ba487772fa11`. Repository public [NTanTai004/BepNha](https://github.com/NTanTai004/BepNha). Không thay đổi 46 bảng hoặc quyền RLS; không kích hoạt Data API, không nâng gói trả phí.

## 1. Kết luận

**197/197 ca hoặc nhóm kiểm thử độc lập đạt** trong run [52224075479](https://github.com/NTanTai004/BepNha/actions/runs/52224075479) với cả 4 job thành công. Trong đó 19/19 nhóm UI Chromium thật; 3/3 concurrency PostgreSQL native của kho; 8/8 kiểm thử native TLS, gồm 2 worker tranh một công việc chỉ một bên claim. 4/4 ca Auth HTTPS thực trên Cloud chạy lại riêng (1 SKIP email), không cộng vào 197. Npm audit production trả 0 lỗ hổng được công cụ báo tại thời điểm kiểm tra; không phải chứng nhận an ninh toàn diện. Các ca cloud SQL của v1.0 đã có bằng chứng 67/67 qua SQL Editor + smoke CI 10 PASS/3 SKIP và API health đạt, không cộng lại; **không** chạy lại SQL trực tiếp Cloud với v1.0.1 vì credential kiểm thử tạm đã thu hồi. Không có URL triển khai production.

## 2. Tổng hợp lỗi/rủi ro và xử lý

| Mã | Mức độ | Trước sửa và tác động | Cách xử lý | Bằng chứng sau sửa |
|---|---|---|---|---|
| BUG-01 | Cao | Giá trị nhầm service key trong biến ANON được chấp nhận ở baseline, có thể trả về /api/config | Kiểm tra publishable/legacy anon và HTTPS origin, chặn startup khi sai; demo trả null; không ghi key | REG-01/02/05 |
| BUG-02 | Trung bình | Baseline JSON hỏng trả 500 SERVER_ERROR; body quá lớn không được phân loại riêng | JSON 400 INVALID_JSON, payload lớn 413 PAYLOAD_TOO_LARGE, encoding không hỗ trợ 415; không echo raw body | REG-06 |
| BUG-03 | Trung bình | Baseline token không tồn tại trả EMAIL_NOT_VERIFIED, gây hướng dẫn sai | Tách AUTH_REQUIRED và EMAIL_NOT_VERIFIED; HTTP Auth 400/401/403 trả 401 | REG-07 |
| BUG-04 | Cao | Baseline gửi lại cùng endpoint không ID trả 409; ID cũ đặt sessionStorage dùng chung, reload/tab mới không giữ đúng | Tạo ID ổn định theo actor+endpoint, INSERT conflict id rồi UPDATE chính chủ; localStorage theo account; stale ID/legacy conflict có đường retry và renew; tách đăng ký thiết bị khỏi preference | REG-04/08/09; M08 kiểm tra trình duyệt và push thật |
| BUG-05 | Cao | Baseline HTTPS port 444 với hostname cho phép được chấp nhận; rủi ro gửi sai đích | Chỉ HTTPS host allowlist, không port lạ/userinfo/fragment; worker kiểm tra lại đích từ SQL | REG-03/09 |
| BUG-06 | Cao | Rà soát worker: hai tiến trình đọc cùng pending job trước khi tăng attempt; timer startup không được hủy khi stop | UPDATE claim nguyên tử, lease 5 phút, attempt hạn tối đa 3, lấy endpoint hiện hành khi claim, timeout 15s; stop hủy cả interval/startup | REG-10, NATIVE-DRV-08 hai kết nối thật; không gửi push thật |
| BUG-07 | Cao | Rà soát: cấu hình VAPID sai có thể ném lỗi lúc worker khởi động hoặc expose mistaken private key | Validate public key 65 byte; không expose khi push chưa cấu hình; xử lý lỗi, giữ in-app; API registration chặn khi tắt | REG-11, REG-05, kiểm thử worker native |
| BUG-08 | Trung bình | Rà soát modal phụ thuộc callback onClose mới mỗi lần render, có nguy cơ mất focus khi gõ; useAction chỉ khóa bằng state | Ref giữ callback, effect mount ổn định, trap bàn phím; ref khóa hành động ngay trước await | UI-18 gõ từng ký tự và Escape PASS |
| BUG-09 | Trung bình | Rà soát phòng vệ: modal AI/nhập kho ngoài main keyed theo kho; khi đổi ngữ cảnh tự động có nguy cơ giữ state cũ | Key theo spaceId, chỉ render nhập kho nếu có quyền; chuyển kho thủ công vẫn đóng overlay như thiết kế | UI-19 chuyển kho đóng, mở lại chỉ scope mới; M04 thu hồi/rejoin trên thiết bị thật |

Các dòng BUG-01/02/03/04/05 đã tái hiện trước sửa trên checkout v1.0 bằng fixture: privileged config accepted; malformed JSON=500; invalid token code EMAIL_NOT_VERIFIED; đăng ký đầu=200 và retry không ID=409; port lạ=200. BUG-06/07/08/09 phát hiện qua rà soát đường thực thi, có ca hồi quy bao phủ các thay đổi; không coi rủi ro giả định là sự cố đã xảy ra production. Không tạo migration hoặc sửa DB thật.

## 3. Kiểm thử lại và chứng cứ

| Lớp kiểm thử | Số đạt / chạy | Kết quả |
|---|---:|---|
| Unit parser, barcode, recommendation, AI draft và security | 21/21 | PASS |
| SQL business, fresh-install mock Auth, vai trò runtime (45+27+18) | 90/90 | PASS |
| HTTP nghiệp vụ / quyền, test Auth fixture | 46/46 | PASS |
| HTTP hồi quy REG-05–10 | 6/6 | PASS |
| Realtime Socket.IO | 4/4 | PASS |
| PostgreSQL native concurrency FEFO | 3/3 | PASS |
| PostgreSQL 17 native TLS + API + worker | 8/8 | PASS |
| Chromium E2E desktop + viewport mobile | 19/19 | PASS |
| **Tổng (không cộng trùng local rerun)** | **197/197** | **PASS** |
| Cloud Auth HTTPS read-only (riêng) | 4/4 | PASS; 1 SKIP hosted email |

Lần chạy CI đầu [52223637260](https://github.com/NTanTai004/BepNha/actions/runs/52223637260) có 17 UI PASS, 2 FAIL: kịch bản UI-19 chờ modal mở sau đổi kho nhưng UI đúng thiết kế là đóng modal; test dừng trước khi trả về kho cá nhân, làm UI-13 đo tồn kho sai scope (130 thay vì 250). Sửa kịch bản kiểm tra modal đóng, mở lại kiểm tra conversation cũ vắng mặt; finally luôn khôi phục kho cá nhân. Chạy lại toàn bộ CI trên commit 809dd2c: 19/19 UI, 4/4 job PASS. Không che hoặc bỏ ca thất bại. Test runner local ban đầu realtime timeout do khởi động chậm khi chạy đồng thời build, tăng giới hạn chờ 90 giây và fail fast nếu process exit; lần serial local 4/4 đạt. Chromium local thiếu binary và tải Playwright bị ECONNRESET; chuyển sang runner GitHub thực, Chromium install + E2E thành công. npm ci dùng cache workspace vì cache home không ghi được; không đổi lockfile dependencies.

### Luồng nghiệp vụ và các nhóm UI

- Nhập 2 lô gạo 200g + 150g; kho 0 trước xác nhận, 350g sau xác nhận. Tạo món và thực đơn không trừ kho; xác nhận nấu 220g theo FEFO còn 130g; tick checklist không tăng kho, xác nhận mua 120g → 250g. Ledger SQL và người thao tác đúng.
- OCR hóa đơn bằng Tesseract.js thực, đọc HSD nhãn 31/01/2027 trong ảnh tổng hợp; barcode ZXing đọc EAN-13 3017620422003, không tự điền hạn; nhận dạng ảnh cà rốt COCO-SSD thật; người dùng sửa/confirm. Không suy rộng độ chính xác từ một mẫu.
- Desktop 1440×900 và mobile viewport 390×844; widget theo thứ tự và ẩn/khôi phục, chat gia đình gửi/lấy tin, trợ lý riêng, stats, quản trị danh mục và nguồn bảo quản; modal gõ từng phím, chuyển kho đúng, offline shell không cache API, không pageerror.
- Auth/RLS: 401/403/422/409/413 đúng; nonmember bị từ chối, revoke/rejoin cutoff, chat raw và ghi stock raw bị từ chối; riêng AI và admin. PostgreSQL concurrency: giao dịch thứ hai chờ lock, sau khi transaction một commit thì giao dịch hai thất bại thay vì trừ vượt, retry không trừ hai lần.
- Push: đăng ký lặp cùng tài khoản không ID trả cùng ID; account khác không được chiếm; 2 kết nối worker cùng claim chỉ một có attempt. Không gửi push bên ngoài trong fixture.

## 4. Hạn chế, không tính PASS sai

Live Auth GET health/settings/user thiếu bearer đạt; email xác minh/reset thực, Auth + API Cloud business có người dùng thật, worker Cloud, VAPID/Web Push thiết bị, private Storage Cloud, Gemini thật, camera thiết bị vật lý, PWA cài thực trên iOS/Android, triển khai HTTPS public chưa nghiệm thu. Không phải các lỗi đã được tái hiện. Push vẫn at-least-once khi crash sau provider nhận nhưng trước cập nhật DB; không hứa exactly-once. Vite build cảnh báo chunk >500 kB, không lỗi build; cần đo thiết bị/mạng thực tế trước tối ưu thêm. Bản kiểm thử được thực hiện với dữ liệu tổng hợp; không khẳng định bao phủ 100% hay production-ready.

Danh sách 12 kịch bản và điều kiện để người dùng nghiệm thu: [MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md). Bằng chứng chi tiết [v101_ci_results.md](evidence/v101_ci_results.md), [workflow](https://github.com/NTanTai004/BepNha/actions/runs/52224075479) và artifact screenshot/JSON (14 ngày). Báo cáo lịch sử [TEST_REPORT.md](TEST_REPORT.md), [cloud v1.0](evidence/cloud_ci_runtime.md).

