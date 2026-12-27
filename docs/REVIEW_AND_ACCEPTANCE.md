# Rà soát thiết kế và tiêu chí nghiệm thu Bếp Nhà

**Căn cứ:** phạm vi chức năng v0.4, giao diện v0.4.1, thiết kế kỹ thuật v0.5, UML bản chốt 15 trang và ERD/DFD v0.5.2. Tài liệu này là kế hoạch nghiệm thu; **không phải báo cáo kết quả thử nghiệm**.

## 1. Kết luận rà soát trước triển khai

- Một ứng dụng React + TypeScript responsive/PWA, Express REST và PostgreSQL Supabase. Cùng mô hình space cho kho cá nhân và hộ chung; không xây hai hệ thống.
- PostgreSQL schema nghiệp vụ riêng; backend kiểm tra phiên Auth và quyền hiện tại. 46 bảng, 351 cột, 101 FK bao gồm FK sang Supabase Auth, 46 bảng RLS; script triển khai đã có. Các truy vấn và hàm nghiệp vụ đã phản ánh PK/FK composite trong UML chốt.
- FEFO, idempotency, snapshot định lượng, UUID, ngày trên nhãn so với ngày tham khảo, cờ lượng ước tính và đơn vị cơ sở là các bất biến, không thay thế bằng logic giả lập UI.
- Tính năng nhận diện đầu vào phải tạo nháp, không tự cập nhật kho. Barcode EAN/UPC thường chỉ định danh sản phẩm; hạn thực tế thuộc từng lô, không được tự suy diễn. Nếu không đọc được, cho xác nhận tay. AI phải dùng trạng thái kho do backend tính, không được tự ghi dữ liệu.
- Chế độ “Nấu ngay, không cần mua thêm” phải lọc đủ lượng chắc chắn với số phần hiện tại, không chỉ xếp hạng. Nhóm cần xác minh lượng ước tính và nhóm thiếu nguyên liệu phải phân biệt. 
- Chat gia đình kiểm tra quyền trên mỗi lần đọc, ghi, tải ảnh, reply/reaction/pin/share, trạng thái chưa đọc và realtime; cutoff đợt tham gia hiện tại. Chat AI cá nhân tách riêng.
- Push, OCR, AI model và nhà cung cấp còn phụ thuộc khả năng miễn phí/cấu hình; không mua gói hay tạo dữ liệu giả để tuyên bố hoàn thiện. Xác minh/reset email cần cấu hình SMTP phù hợp khi triển khai công khai. Cần báo rõ giới hạn, không bỏ xác minh để né kiểm thử.

## 2. Ma trận yêu cầu và ca kiểm thử

| ID | Kiểm thử / điều kiện | Kỳ vọng |
|---|---|---|
| FR01-01 | Auth signup, xác minh, login, reset, logout | Không lưu mật khẩu nghiệp vụ; phiên không hợp lệ bị 401; không mở API khi chưa Auth |
| FR01-02 | Hai user, tạo personal + household, mời, chấp nhận, đổi quyền | Một personal; kho chung đồng bộ; owner/member/viewer đúng quyền; outsider 403/404 |
| FR01-03 | Sở thích/nguyên liệu tránh, dashboard widget | Tách theo tài khoản; lưu lại sau reload |
| FR02-01 | Nhập thủ công nhiều dòng, sửa/xóa trước xác nhận | Nháp không tăng tồn; confirm tạo lô đúng |
| FR02-02 | OCR hóa đơn/nhãn | Chỉ gợi ý trường đọc được; sửa dòng và xác nhận; không tạo dữ liệu giả |
| FR02-03 | Barcode có/không có mapping; cùng code hai hạn | Nhận diện sản phẩm độc lập ngày; hai lô riêng; unknown cho nhập tay |
| FR02-04 | Ảnh thực phẩm | Model đề xuất tên nếu có; không đoán lượng/hạn; fallback nhập tay |
| FR02-05 | Retry confirm cùng khóa; payload đổi | Không nhân đôi, conflict nếu request khác |
| FR03-01 | Nhập 2 lô, exact / estimated, đơn vị | Tổng và từng lô đúng; cờ ước tính; chặn quy đổi khác chiều |
| FR03-02 | Hạn thực / mốc tham khảo / chưa biết / đã quá | Trạng thái khác nhau, không coi là đảm bảo an toàn; quá hạn thật không khả dụng |
| FR03-03 | Điều chỉnh lượng/loại bỏ/ghi lý do | Log actor, delta và số dư khớp; không âm |
| FR04-01 | Gợi ý theo ưu tiên và khẩu phần | Tính lượng cần, thiếu, hợp lệ, đổi thứ tự theo mục tiêu |
| FR04-02 | A chắc đủ, B thiếu, C lượng ước tính; gấp đôi khẩu phần | Chế độ không mua thêm chỉ A chắc đủ; B là thiếu; C cần kiểm tra |
| FR04-03 | Chat hỏi kho / lọc cùng dữ liệu | Cùng phân loại đủ/thiếu; không tự ghi kho; tách lịch sử AI |
| FR04-04 | Tạo/gợi ý công thức AI | Định lượng và food ID chuẩn; cần duyệt; không dùng công thức chưa validate |
| FR05-01 | Lập 2 bữa × 250 g từ kho 350 g | Thiếu tổng 150 g, không trừ kho khi lập |
| FR05-02 | Nấu bữa 1 thực 220 g, lô A200/B150 | FEFO A200/B20; còn 130 g; bữa 2 thiếu 120 g |
| FR05-03 | Mua thêm, tick rồi xác nhận | Tick không tăng kho; xác nhận 120 g → tồn 250 g; retry không tăng |
| FR05-04 | Thiếu hoặc concurrent confirm | Rollback, không tồn âm; xác nhận trùng không trừ lần hai |
| FR05-05 | Ngày/tuần, kế hoạch chỉnh tay / AI | Chuyển góc nhìn, thay số phần, lưu snapshot |
| FR06-01 | Quá hạn/sắp đến hạn/low stock/bữa ăn | In-app có cảnh báo thật; loại cảnh báo và tùy chọn đúng |
| FR06-02 | Push được phép/từ chối, tắt/mute, dedup | Push thật trên thiết bị hỗ trợ; fallback in-app; không báo trùng/lộ |
| FR07-01 | Thống kê nhập/dùng/bỏ, thời gian, giá thiếu | Nhóm đúng unit; tiền chỉ tính giá biết; ledger đúng |
| FR07-02 | Global admin vs thường | Admin CRUD danh mục; không đọc kho/chats không có quyền |
| FR08-01 | Hai thành viên gửi/nhận, reload, retry | Đồng bộ, tin nhắn lưu SQL, chống trùng, phân trang |
| FR08-02 | Member mới, thu hồi, tái gia nhập | Cutoff mới; tin cũ, reply/pin/reaction/ảnh không lộ; mất quyền ngay |
| FR08-03 | Chat reply, reaction, pin, share, ảnh, mute, unread | Kiểm tra quyền từng loại; không tự thay đổi kho |
| UX-01 | Desktop 1440px và điện thoại 390px | Bố cục phù hợp, chữ rõ, điều hướng, nút nổi không che thao tác |
| UX-02 | PWA manifest, service worker, reload, offline | Cài được trong môi trường hỗ trợ, không cache token/kho/chat |
| SEC-01 | Token giả/thiếu/hết hạn, request actor spoof | 401/403; actor từ JWT đã xác minh |
| SEC-02 | SQL injection, input sai, kích thước/rate | Query có tham số; lỗi không lộ secret/raw SQL |
| SEC-03 | Repo public, bundle và env | Không mật khẩu, API key bí mật, token, PII; chỉ placeholder |
| SEC-04 | Backend role và Data API/anon | Không dùng postgres admin runtime; không grant dữ liệu raw chat/AI; RLS |
| DB-01 | Chạy SQL migrations và DB test | Schema khớp, checks thực thi thành công, rollback test |
| DB-02 | Runtime kết nối PostgreSQL thật | Kết nối TLS, role hạn chế, đọc dữ liệu thật; kiểm tra ghi rollback hoặc fixture test riêng |
| BUILD-01 | npm ci / typecheck / build / start | Không lỗi; chạy được từ hướng dẫn README |

## 3. Phương pháp xác nhận

Thực hiện test thực tế theo lớp: kiểm thử SQL độc lập (không dùng kho thật), API tích hợp, giao diện trên viewport desktop/mobile, và smoke PostgreSQL cloud. Mỗi ca ghi môi trường, bước thực hiện, kết quả thực tế, PASS/FAIL/BLOCKED/NOT RUN, bằng chứng có thể tái lập; không đánh đồng SQL mock Auth, Auth thật, kiểm tra giao diện và kiểm tra hai kết nối PostgreSQL. Tách dữ liệu thử nghiệm khỏi người dùng thật. Không đưa thông tin định danh hoặc bí mật vào repo công khai.
