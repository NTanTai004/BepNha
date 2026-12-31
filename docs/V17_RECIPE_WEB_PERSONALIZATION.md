# Bếp Nhà 1.7.0 — Công thức Internet và khẩu vị cá nhân

## Điểm mới

- Trợ lý có mục **Nguồn: Tự động / Theo kho / Internet**. Tự động nhận diện câu hỏi như “gợi ý công thức các món mà không có nguyên liệu sẵn trong kho”, “tìm công thức trên Internet”, hoặc “gợi ý món chay ngoài kho”. Hỏi công thức ngoài kho không còn bị chuyển thành danh sách thiếu nguyên liệu của kho.
- Chế độ Internet tra cứu công thức thật qua [TheMealDB V1](https://www.themealdb.com/api.php), gồm tên gốc, nguyên liệu/định lượng từ nguồn và liên kết đến từng công thức. Khi Ollama sẵn sàng, có thể diễn giải tiêu đề/cách làm ngắn bằng tiếng Việt, nhưng thông tin nguồn gốc vẫn hiển thị ngay cả khi model không trả lời. Không cho model tự tạo URL. Không tuyên bố món đủ kho, không tự tạo công thức/giỏ mua sắm/thực đơn, không trừ kho.
- TheMealDB là cơ sở công thức công khai, không phải công cụ tìm kiếm toàn bộ Web. Từ khóa trong danh sách món/nhóm ẩm thực phổ biến (ví dụ phở bò, món chay, món Nhật, mì Ý); nếu tên không nhận diện được, nguồn không phản hồi hoặc không có công thức phù hợp, báo rõ và không bịa nguồn. Công thức ngoài danh mục có thể tạo thủ công hoặc dùng tính năng nhập URL có cấu trúc.
- API key thử nghiệm miễn phí “1” chỉ dành cho học tập/phát triển tại localhost, theo [điều khoản TheMealDB](https://themealdb.com/terms_of_use.php). Không cần tài khoản hay thanh toán cho đồ án cục bộ. Nếu công khai triển khai dịch vụ thương mại/app store, cần kiểm tra lại điều khoản và key phù hợp. RECIPE_WEB_ENABLED=0 tắt chức năng Internet; bản demo localhost mặc định bật. Không bật chế độ cloud Ollama hoặc gửi dữ liệu thật đến Gemini.
- Từ khóa gửi API chỉ chọn từ danh sách công khai định sẵn; không gửi câu hỏi thô, tên/email người dùng, dữ liệu kho, ID, lịch sử riêng, nhãn dị ứng hay khẩu vị cá nhân lên TheMealDB. Khẩu vị được đối chiếu ở backend. Không tự gửi yêu cầu Internet khi tra cứu theo kho.
- Cá nhân hóa: lấy **khẩu vị đã lưu** của tài khoản đang dùng và người cùng ăn được chọn. Tránh/Dị ứng có ưu tiên cao nhất; Không thích được ưu tiên thấp hơn, không coi là dị ứng, chỉ cân nhắc khi không có lựa chọn phù hợp hơn; Ưa thích tăng ưu tiên khi không xung đột. Kiểm tra tên và biệt danh của nguyên liệu cần tránh. Hiển thị danh sách khẩu vị đã áp dụng cho lượt hỏi đề xuất món/thực đơn, không đọc hội thoại hay ghi chú riêng của thành viên khác. Chỉ thay đổi khẩu vị khi người dùng tự lưu ở Cài đặt.
- Thuật toán thực đơn vẫn tính lượng sẵn có, mục tiêu mua thêm, FEFO và thực đơn đã lập, nhưng ưu tiên món hợp khẩu vị trong phương án sẵn có. Gợi ý Internet tách khỏi công thức đã lưu. Không có cập nhật CSDL, giữ schema v1.6 (marker baseline 15/chat 14).

## Kịch bản sử dụng

1. Mở chatbot, chọn Internet hoặc giữ Tự động rồi hỏi “Tìm phở bò trên Internet”. Mở link nguồn, kiểm tra nguyên liệu.
2. Trong Cài đặt → Khẩu vị, ví dụ lưu Cá = Không thích, Sữa tươi = Tránh, Chuối = Tránh. Hỏi gợi ý món hoặc thực đơn. Kiểm tra khung “Khẩu vị đã lưu”. Nếu dùng chung kho, chọn người cùng ăn để tổng hợp khẩu vị.
3. Hỏi “Gợi ý vài công thức mới ngoài kho trên Internet”; không yêu cầu nguyên liệu phải có sẵn. Kiểm tra các nguồn thực, ghi chú chưa đối chiếu tồn kho.
4. Nếu cần kiểm tra chỉ kết nối nguồn public trên Windows: npm.cmd run test:recipe-web:live. Test này không dùng CSDL, khóa hay tài khoản. Bật Internet để tra cứu; không cần tải model lại. Kiểm tra nhãn và thành phần thực tế; lọc từ tên nguyên liệu không bảo đảm dị ứng/dinh dưỡng.

## Kiểm thử

- API nguồn thật TheMealDB: tra cứu danh mục Vietnamese và Vegan và tên Beef pho qua HTTPS đều trả dữ liệu; kiểm tra trực tiếp URL món Beef pho HTTP 200. Dùng từ khóa công khai và fixture, không truy cập khẩu vị thật trên CSDL người dùng.
- Kiểm thử Node: **95/95 nhóm/test PASS**, bộ hồi quy tích hợp và kiểm thử tìm nguồn, lỗi mạng, không bịa nguồn, kho trống, khóa bí mật không đi ra ngoài, khẩu vị riêng và người cùng ăn, không ghi kho/thực đơn trước xác nhận.
- Chromium: **4/4 nhóm chức năng mới PASS** gồm tìm Internet tự động và thủ công trên 320px; liên kết nguồn và nguyên liệu, không trộn thẻ gợi ý kho; khẩu vị tổng hợp và lịch thực đơn trên giao diện 390px. Dữ liệu giả lập, không phải nghiệm thu trên thiết bị vật lý.
- Kiểm thử v1.1/hồi quy khẩu vị: 13 nhóm tích hợp + 22 nhóm dietary PASS; build Vite/TypeScript thành công.
- Không chạy lại SQL. Kiểm thử mô hình Ollama thật đã được người dùng thực hiện ở v1.6; diễn giải Internet v1.7 kiểm thử provider fixture, nguồn API công khai thật đã được kiểm tra. Độ chính xác câu trả lời AI thay đổi theo model và câu hỏi.
