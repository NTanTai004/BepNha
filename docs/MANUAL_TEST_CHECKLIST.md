# Bếp Nhà v1.0.1 — Danh sách nghiệm thu cần người dùng/thiết bị/dịch vụ thật

Ngày lập: 28/12/2026. Không đồng nghĩa các chức năng dưới đây bị lỗi. Đây là các ca chưa đủ điều kiện kiểm thử end-to-end thật; các bài test mô phỏng, SQL Editor, API local và health checks không thay thế chúng. Chỉ dùng tài khoản thử, dữ liệu thực phẩm giả lập, quyền tối thiểu và gói miễn phí; không đưa mật khẩu, token, VAPID private key, storage service key hay ảnh hóa đơn riêng lên GitHub public.

## Chuẩn bị một lần
- Chạy phiên bản v1.0.1 từ main. Chọn môi trường truy cập PostgreSQL thật (máy cá nhân hoặc host đã được phép), đặt riêng DATABASE_URL, SUPABASE_URL và khóa publishable/anon; dùng DATABASE_CA_FILE chính thức nếu cần. Không dùng demo với DB thật.
- Địa chỉ ứng dụng phải là origin chính xác trong danh sách Redirect URLs của Supabase (localhost khác 127.0.0.1; điện thoại/host dùng HTTPS). Kiểm tra /api/health trả status=ok, database=supabase sau khởi động. Smoke Cloud v1.0 đã đạt; muốn chạy trực tiếp lại app v1.0.1 bằng CI cần cấp phép mới cho login/secret tạm, vì login/secret cũ đã thu hồi.
- Dùng hòm thư thử do chủ dự án cho phép. SMTP mặc định Supabase chỉ gửi đến thành viên của tổ chức, 2 email/giờ toàn dự án theo tài liệu hiện hành. Không tắt xác minh; chờ đúng giới hạn hoặc cấu hình SMTP hợp lệ. Có thể test local bằng Mailpit; kết quả không thay thế email hosted.
- Hai thiết bị/tài khoản thử A (owner) và B (member), thêm C viewer nếu có; không mời/xóa dữ liệu người thật. Ghi mã ca, thiết bị, trình duyệt, giờ, kết quả thực tế, ảnh đã che thông tin nhạy cảm. Mỗi ca chọn PASS / FAIL / BLOCKED. Dọn fixture sau khi thử; Auth FK có retention, không xóa cascade tùy tiện.

## Kịch bản

| Mã | Chức năng / điều kiện | Thao tác | Kỳ vọng |
| --- | --- | --- | --- |
| M01 | Đăng ký + email xác minh hosted; hòm thư được phép | Đăng ký tài khoản mới, thử đăng nhập trước xác minh, mở email link, quay lại đúng origin, đăng nhập | Trước xác minh bị từ chối; link đúng; đăng nhập được; đúng một profile/kho cá nhân |
| M02 | Quên mật khẩu hosted, cùng origin | Yêu cầu reset ở đúng tài khoản thử, nhận link; nhập mật khẩu mới, đăng xuất, thử mật khẩu cũ rồi mới | Link mở màn hình đặt lại; mật khẩu cũ thất bại, mật khẩu mới thành công; không cần tắt xác minh |
| M03 | API với Auth và PostgreSQL Cloud thật | A tạo kho, nhập 2 lô gạo giả 200g + 150g; tạo bữa, đổi lượng dùng 220g và xác nhận. Tạo checklist 120g, tick rồi xác nhận mua. Khởi động lại app | 350g → 130g → 250g; chỉ xác nhận thay đổi kho; FEFO, ledger, retry không trừ/cộng hai lần; dữ liệu còn sau restart |
| M04 | Thành viên và chat trên 2 máy, Cloud/realtime | A gửi tin cũ, mời B; B chỉ thấy tin mới. Gửi ảnh/reply/react/pin/share, thu hồi B và mời lại | Không thấy lịch sử trước lần tham gia hiện tại; lệnh truy cập cũ/ảnh/ghim/unread bị chặn; A/B không thấy AI chat riêng |
| M05 | PWA thật (iPhone Safari / Android Chrome / Windows Edge hoặc Chrome) | Mở HTTPS; cài/thêm màn hình chính, chạy icon, xoay màn hình, thao tác sidebar/bottom nav/floating +, widget | Icon/manifest đúng; không tràn ngang; bấm chạm/keyboard được; cài đặt đúng; offline chỉ trang dự phòng, dữ liệu riêng không cache; quay online bình thường |
| M06 | Camera thiết bị thật, OCR & barcode | Thử quyền cấp/từ chối camera, barcode trên các góc sáng/tối; ảnh hóa đơn tiếng Việt rõ/mờ và nhãn HSD/EXP; sửa rồi hủy một draft, xác nhận draft khác | Có fallback upload/nhập tay; barcode không bịa HSD; OCR đọc đề xuất, trường thiếu rõ; hủy draft giữ nguyên kho, chỉ xác nhận mới ghi kho |
| M07 | Nhận diện ảnh thực phẩm thật | Chụp tối thiểu 10 ảnh nhiều điều kiện: táo, cà rốt, chuối, món ngoài danh mục | Trả đề xuất khi đủ tin cậy, không đoán khối lượng/hạn; sửa tay; ghi đúng loại được xác nhận. Ghi tỷ lệ nhận diện từng nhóm, không dùng một ảnh làm độ chính xác toàn hệ thống |
| M08 | Web Push trên thiết bị thật; worker/VAPID/HTTPS | Đăng ký thiết bị; bật và lưu loại thông báo, tạo lô gần hạn, chờ worker. Thử reload/đổi tài khoản, đăng ký lại, giờ yên lặng, tắt thiết bị và thu hồi thành viên | Nhận thông báo chung, không lộ nội dung; no duplicate registration; giờ yên lặng và quyền được tôn trọng; click mở app; tắt/thu hồi thì không được gửi mới (không thể thu hồi thông báo đã tới) |
| M09 | Supabase Storage bucket private thật | Cấu hình bucket private, khóa server-side riêng. A/B gửi ảnh JPG/PNG/WebP ≤4MB; thử quá cỡ/định dạng sai, truy cập trực tiếp bằng link đối tượng, B rời và truy cập ảnh cũ | API ảnh đúng quyền; raw public URL không mở, người ngoài/đã rời bị chặn; upload lớn/sai bị từ chối; retry không tạo tin trùng; không lộ service key |
| M10 | Gemini thật với khóa API hợp lệ, quota miễn phí; chỉ thử với người lớn, kiểm tra điều khoản trước khi bật cho ứng dụng gia đình | Hỏi AI khi không đồng ý gửi provider; rồi đồng ý với dữ liệu thử tổng hợp; xem structured_result.provider trong phản hồi API (không lưu token); yêu cầu món không mua thêm, draft; thử lỗi/quota | Opt-out: provider=algorithm; opt-in thật thành công: provider=gemini. Chỉ gửi ngữ cảnh tối thiểu, không gửi chat nhóm hoặc dữ liệu nhạy cảm vào free tier. Lỗi/quota: fallback algorithm, không tính là Gemini PASS. Không tự ghi kho |
| M11 | Mất mạng, refresh phiên và nhiều thiết bị | Dùng app live trên Wi-Fi và 4G; mất kết nối khi nhập/xuất, thử lại; đăng xuất và login; kiểm tra token refresh/multi-tab | Không báo thành công giả, retry không ghi lặp; chỉ dữ liệu của phiên hiện tại, token hết hạn bị từ chối, không cache dữ liệu riêng |
| M12 | Nghiệm thu vận hành miễn phí | Chọn host HTTPS có outbound SQL, worker chạy nếu được; kiểm tra quota thực tế, cold start, log lỗi, rollback khi deploy hỏng | Không tự nâng gói; không commit bí mật; health + kiểm thử M01–M11 trên URL thực; không coi repo public là website đã triển khai |

## Nguồn triển khai chính thức
- Supabase SMTP: https://supabase.com/docs/guides/auth/auth-smtp
- Kiểm thử Auth/Mailpit: https://supabase.com/docs/guides/auth/testing-auth-flows
- Redirect URL: https://supabase.com/docs/guides/auth/redirect-urls
- SSL verification: https://supabase.com/docs/guides/platform/ssl-enforcement
- Apple Web Push: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers (iOS Home Screen web app từ 16.4, quyền user gesture).
- Gemini API: https://ai.google.dev/gemini-api/docs/api-key và https://ai.google.dev/gemini-api/terms (dùng dữ liệu tổng hợp, không dùng nội dung riêng tư cho gói miễn phí).
- Supabase Storage private: https://supabase.com/docs/guides/storage/buckets/fundamentals
- Kiểm thử trước: docs/TEST_REPORT.md, docs/evidence/cloud_ci_runtime.md; bản vá: docs/REGRESSION_REPORT.md.

Chưa có kết quả PASS/FAIL của thiết bị/dịch vụ thật cho M01–M12 tại thời điểm lập; ghi actual vào biên bản sau khi thực hiện.
