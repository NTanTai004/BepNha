# Bếp Nhà v1.10.0 — Trợ lý tự do, không hồ sơ khẩu vị

## Thay đổi

- Bỏ mục **Khẩu vị của riêng bạn** khỏi Cài đặt, mục tiêu Theo khẩu vị và lựa chọn người ăn để lấy khẩu vị trong chatbot. API hồ sơ khẩu vị cũ trả HTTP 410. Không đọc bảng khẩu vị hoặc nhóm kiêng đã lưu để trả lời, gợi ý món hay kế hoạch.
- Không xóa dữ liệu lịch sử, không thay schema. Các tùy chọn riêng không liên quan (giờ, widget, mục tiêu kho, thông báo) vẫn tồn tại. Lựa chọn người ăn để lên lịch và khẩu phần vẫn hoạt động.
- Điều kiện kiêng do người dùng nói hoặc chọn trong lượt hiện tại vẫn có hiệu lực, không lưu thành hồ sơ. Các cảnh báo an toàn dị ứng vẫn giữ; không đảm bảo an toàn tuyệt đối.
- Chế độ Tự động: câu hỏi kiến thức, thực đơn chung, kỹ thuật nấu mặc định dùng AI và ngữ cảnh mới của hội thoại. Không đưa hồ sơ hoặc dữ liệu kho vào prompt. Không chuyển về kho nếu AI lỗi. Chỉ hỏi kho / hạn / thực đơn đã lên / chọn Theo kho hoặc yêu cầu không mua thêm mới dùng dữ liệu nghiệp vụ khi liên quan.
- Lập công thức mới tách khỏi tồn kho và danh mục đã lưu; nhập nguyên liệu chưa biết ở bước kiểm tra nháp. Không tự lưu hoặc trừ kho.
- Tìm Internet sử dụng TheMealDB, không phải tìm kiếm toàn web. Nếu nguồn không có đúng món và có thể tạo một bản nháp đúng yêu cầu, tự động thử AI cục bộ hoặc mẫu Bếp Nhà; nhãn nói rõ không phải kết quả Internet, không bịa link. Không tự ý thay món.
- Không gửi các lượt AI cũ vốn đã chứa ngữ cảnh khẩu vị vào mô hình. Lịch sử hội thoại vẫn hiển thị. Các lượt mới có thể tham chiếu nhau bình thường.

## Cách tự kiểm tra
Mở cuộc trò chuyện mới, nguồn Tự động và bật AI cục bộ:
- Gợi ý thực đơn ngày mai cho 5 người (không yêu cầu kho).
- Hãy giải thích một câu hỏi kiến thức bất kỳ.
- Tìm công thức sườn sốt chua ngọt; nếu nguồn không có, xem bản nháp được ghi nhãn rõ.
- Tạo công thức món bất kỳ ngoài danh mục.
- Trong kho còn bao nhiêu thực phẩm? (lúc này mới sử dụng dữ liệu tồn thật).
- Thử câu hỏi với điều kiện cụ thể như không ăn cá, không cay; các lần hỏi sau không tự áp dụng điều kiện đã lưu.

Cập nhật bằng ZIP vào thư mục đang chạy v1.9.0, giữ .env và CA. Không cần migration, không kéo model lại. Qwen3 4B chạy cục bộ có thể trả lời sai hoặc không đủ; phần tìm kiếm Internet chỉ bao gồm dữ liệu thực sự nhận từ nguồn, không đảm bảo toàn bộ công thức trên thế giới đều tìm thấy.
