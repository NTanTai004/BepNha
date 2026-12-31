# Bếp Nhà v1.8 — số lượng còn lại, loại bỏ thực phẩm và thống kê hao phí

## Khi thao tác trong kho

- Mở lô thực phẩm còn sử dụng được, chọn **Chỉnh lượng còn lại**: số nhập là tồn thực tế sau khi chỉnh, cho phép bằng 0. Đây là kiểm kê, không ghi thành lãng phí. Để bổ sung lượng thực tế, chọn **Bổ sung**; hệ thống tạo lô điều chỉnh riêng, giữ nguyên chứng từ nhập cũ.
- Với lô đã quá hạn ghi trên nhãn, hệ thống hiển thị cảnh báo ở Trang chủ, Kho và Thông báo, cả khi chưa cấu hình worker. Dấu ! trên chuông nhắc người dùng kiểm tra tồn thực tế. Chọn **Loại bỏ**, mặc định số còn lại sau loại bỏ bằng 0 (bỏ toàn bộ lô); có thể sửa số còn lại nếu chỉ bỏ một phần. Kiểm tra lượng, đơn vị và lý do, sau đó xác nhận. Hủy xác nhận không thay đổi số lượng. Không cung cấp lựa chọn sử dụng lô đã hết hạn trên nhãn; có thể chỉnh thông tin hạn nếu nhập sai.
- Mốc bảo quản tham khảo đã qua không đồng nghĩa với hạn trên nhãn đã hết. Cảnh báo tách riêng; người dùng kiểm tra tình trạng trước khi quyết định. Worker có cấu hình sẽ tạo nhắc việc khi gần hạn và nhắc mới riêng khi qua hạn; không tự loại bỏ hàng. Web Push vẫn cần worker, cấu hình VAPID và quyền thiết bị.
- Lô hết số lượng biến mất khỏi danh sách tồn hoạt động nhưng vẫn tồn tại trong dữ liệu và lịch sử. Tài khoản chỉ xem không được điều chỉnh hoặc loại bỏ.

## Thống kê

Vào Thống kê, chọn khoảng ngày theo múi giờ của kho. Tổng nhập, nấu/sử dụng, loại bỏ, điều chỉnh giảm được tách theo đơn vị; không gộp gam, ml và số quả. Mục **Thực phẩm đã loại bỏ** hiển thị tên, lượng, lý do, thời gian và giá trị hao phí của từng giao dịch đã xác nhận, tối đa 100 dòng mỗi trang, với điều hướng trang. Giá trị lãng phí đã biết lấy từ chi phí theo tỷ lệ lượng loại bỏ của lô gốc. Nếu không có giá, giữ giá trị rỗng và hiển thị số giao dịch chưa có giá, không tính bằng 0 đồng. Dữ liệu báo cáo là từ lịch sử thực tế, không phải AI ước lượng.

## API và cơ sở dữ liệu

Không cần migration: sử dụng bảng `inventory_lots`, `stock_operations`, `inventory_movements` và hàm `adjust_inventory` đã có. UI gửi delta tính từ số tồn mục tiêu, `expected_remaining_qty`, `Idempotency-Key`, lý do và `confirm_discard:true` với thao tác loại bỏ. Sau khi khóa không gian bằng hàm SQL hiện hữu, API kiểm tra số lượng đã quan sát; nếu đã thay đổi bởi thành viên khác, trả 409 và không ghi thêm. Gửi lại đúng khóa/payload trả mã giao dịch cũ, không trừ lần hai. API delta cũ vẫn tương thích với yêu cầu loại bỏ rõ ràng (kind và reason).
`GET /spaces/:space/expiry-count` là cảnh báo tồn đọc theo quyền không gian; không tạo biến động hay phụ thuộc worker. `GET /spaces/:space/stats?from=YYYY-MM-DD&to=YYYY-MM-DD&discard_offset=0` bổ sung danh sách loại bỏ phân trang. Cảnh báo đã xử lý hết lô vẫn là lịch sử; worker không claim push mới cho lô không còn tồn. Không xóa dữ liệu thật và không tắt TLS.

## Kiểm thử

- `node --test tests/v18-discard.test.mjs`: HTTP/SQL với dữ liệu giả lập, bao gồm xác nhận, quyền owner/member/viewer/outsider, thử lại, tồn đã thay đổi, phí đã biết/chưa biết và cảnh báo tách ngày.
- `node tests/v18-discard-browser.mjs`: chạy sau build, Chromium 320/390/1440px; cảnh báo không-worker, từ chối xác nhận, bỏ hết, chỉnh tồn 0, bỏ một phần, bảng thống kê.
- `npm test --prefix tests/native-runtime` (sau npm ci cho thư mục này): PostgreSQL native/TLS, thử hai yêu cầu HTTP tồn đồng thời, một yêu cầu hợp lệ, một bị 409; lặp lại loại bỏ hết không ghi lần hai.
- Không kiểm thử bằng kho thật của người dùng hoặc gửi push thật.
