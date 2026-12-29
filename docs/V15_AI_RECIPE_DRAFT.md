# Bếp Nhà v1.5 — Tạo công thức mới trong trợ lý AI

Gợi ý món và lập kế hoạch vẫn dùng các công thức đã được lưu/kiểm tra trong thư viện, không trực tiếp biến văn bản AI thành món có thể lên lịch. Khi muốn một công thức mới, mở Trợ lý Bếp Nhà và gửi yêu cầu rõ ràng như **“Tạo công thức mới từ gạo và cà rốt cho 2 phần”** hoặc chọn gợi ý nhanh **Tạo công thức mới**. Câu hỏi thông thường như “Hôm nay ăn gì?” vẫn dùng luồng gợi ý hiện tại.

- Kho thật: dùng AI cục bộ Ollama nếu đã cấu hình và bật tự động. Gemini chỉ hoạt động ở demo tổng hợp; không gửi kho thật tới Gemini. Khi AI tắt, thiếu model, không tương thích cấu trúc, thiếu lượng chắc chắn hay vi phạm điều kiện kiêng, app báo lý do và không tạo bản nháp.
- Bản nháp là dữ liệu cấu trúc: một tên món, số phần, thời gian, tối đa 8 nguyên liệu và 6 bước. Model chỉ nhận mã tạm, tên và đơn vị thuộc danh mục được phép đọc, không nhận ID tài khoản/kho hay thông tin đăng nhập. Số phần từ yêu cầu của người dùng. Điều kiện không mua thêm kiểm tra số lượng chắc chắn và các nguyên liệu danh mục được nhắc rõ trong cách làm (kể cả nước, muối, dầu nếu cần; nên khai báo lượng thực có); không thể suy luận đầy đủ mọi nguyên liệu từ lời văn, nên cần kiểm tra thực tế.
- Bản nháp nằm trong hội thoại riêng từng tài khoản và không có trong thư viện công thức. Bấm **Kiểm tra và lưu công thức** để mở biểu mẫu có thể chỉnh tên, lượng, đơn vị, nguyên liệu, bước làm và phạm vi riêng tư/chia sẻ. Nếu thiếu nguyên liệu trong danh mục, bổ sung thủ công, không tự bịa số lượng kho. Đóng biểu mẫu không lưu. Bấm **Lưu công thức** hoặc **Lưu và lên món** mới ghi thư viện. Chỉ xác nhận đã nấu theo luồng cũ mới trừ kho.
- Người xem chỉ đọc và không thể tạo bản nháp có thể lưu trong kho chung; thành viên/owner phải có quyền hợp lệ ở thời điểm truy cập. Chuyển kho/tài khoản giữ nguyên quyền riêng tư.
- AI chat và tạo bản nháp dùng cùng giới hạn gọi model; Ollama chỉ xử lý một yêu cầu đồng thời mỗi server.

## Kiểm thử

`tests/ai-recipe-chat.test.mjs` kiểm tra ý định, quyền, bản nháp/luồng xác nhận, không ghi kho, kiểm tra hạn lượng/kiêng, cổng model cục bộ, trùng request, bảo mật IDs, Gemini test-only. `tests/v15-ollama-browser.mjs` kiểm tra thực tế UI với dữ liệu và model fixture tổng hợp, không gọi model ngoài. Các ca fixture không khẳng định chất lượng/tốc độ model thực trên từng máy người dùng.
