# Bếp Nhà v1.6.0 — cập nhật chat và hỗ trợ Auth cục bộ

## Thay đổi
- Gợi ý nhiều công thức là câu trả lời hội thoại, không còn ép vào schema một bản nháp. Câu lệnh tạo **một** công thức vẫn mở bản nháp có kiểm tra; chỉ lưu khi người dùng bấm xác nhận.
- Yêu cầu món chay trong câu hỏi được xử lý riêng theo lượt: ưu tiên thực vật, loại công thức có nguyên liệu động vật/không rõ khỏi danh sách đề xuất. Không sửa khẩu vị cố định. Kiểm tra nhãn, gia vị và tình trạng thực tế, không coi là tư vấn dinh dưỡng hoặc bảo đảm dị ứng.
- Câu hỏi giới thiệu tính năng trả lời theo chức năng thực tế của ứng dụng, không đọc kho riêng, không ép gợi ý món. Nhãn “Hướng dẫn Bếp Nhà” phân biệt với văn bản sinh từ Ollama.
- Xóa hội thoại AI: xác nhận, chỉ chủ tài khoản, ẩn lịch sử riêng, không thể tự khôi phục trong app. Dữ liệu lịch sử lưu ở CSDL; không tự xóa công thức đã lưu.
- Thu hồi tin nhắn nhóm: chỉ người đã gửi được xác nhận; các thành viên thấy dấu “Tin nhắn đã được thu hồi”. Nội dung/đính kèm/chia sẻ không còn đọc được qua app. Không thể thu hồi bản chụp hay file thành viên đã tải. Không thay đổi thời điểm tham gia hoặc các tin nhắn khác; file lưu trữ riêng không bị xóa vật lý.
- Relay Auth cục bộ tùy chọn: AUTH_LOCAL_RELAY=1 khi máy chủ kết nối HTTPS đến Supabase được nhưng trình duyệt bị lỗi trực tiếp. Giữ xác thực Supabase, TLS, kiểm tra Host/Origin, route giới hạn và no-store; không dùng thông tin SQL để xác thực. Không mở relay ra mạng. AUTH_LOCAL_RELAY=0 dùng đường trực tiếp như trước.

## Nâng cấp
Giữ .env, chứng thư CA, model Ollama và database. Nếu đang ở schema v1.5, chỉ áp dụng hai migration database/13_v15_ai_archive.sql và database/14_v15_chat_recall.sql theo thứ tự. Không chạy lại seed/schema 01–12. Cả hai migration không tự xóa dữ liệu và chạy lại an toàn.
Kiểm tra marker bằng SQL Editor:
    SELECT bep_nha.schema_version_v15() AS baseline,
           bep_nha.schema_chat_recall_v15() AS chat_version,
           to_regprocedure('bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean)') IS NOT NULL AS ai_archive;
Mong đợi 15, 14, true. Khi cập nhật từ mã nguồn, npm ci và npm run build; ZIP nâng cấp có dist mới thì không cần build nếu không sửa mã. Phiên bản Node vẫn >= 22.18.

## Kiểm thử tại máy Dot
- Build TypeScript + Vite: PASS (cảnh báo kích thước bundle như v1.5).
- 85/85 bài kiểm thử Node tự động, gồm kiểm tra Auth relay, hội thoại và gợi ý chay, API/SQL xóa hội thoại, thu hồi tin nhắn.
- 3/3 nhóm Chromium mobile xóa hội thoại AI; bao gồm hủy/xác nhận, chuyển cuộc trò chuyện mới và mở lại.
- 3/3 nhóm Chromium 2 thành viên chat nhóm; chỉ người gửi có nút thu hồi, đồng bộ và thu hồi tin đã tải trên trang cũ.
- Đã kiểm tra các câu hỏi “gợi ý cho tôi vài công thức mới liên quan đến thực phẩm chay” và “giới thiệu cho tôi bạn có thể giúp gì trong app này” bằng fixture Ollama/SQL; không dùng tài khoản thật. Khi nhà cung cấp bị chặn, thẻ gợi ý vẫn loại món thịt/trứng.
- Migration 13 và 14 đã được kiểm tra trong PGlite; chạy lại không xóa hàng lịch sử hiện có. Kết quả thử nghiệm giao diện trình duyệt không phải thiết bị vật lý.
- Ollama smoke thật trên máy Windows của người dùng đã thành công trước cập nhật, chưa nghiệm thu các câu hỏi mới với model thật sau cập nhật. Người chạy cần kiểm tra lại chatbot và quyền thu hồi trên tài khoản thử của chính mình.
- CI: xem GitHub Actions của commit tương ứng; không coi CI thành công trước khi hoàn tất.
