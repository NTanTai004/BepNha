# Bếp Nhà v1.2 — lọc khẩu vị và Gemini
## Chạy bản cập nhật
Nếu CSDL đã ở v1.1, chỉ chạy database/11_v12_dietary_groups.sql trong Supabase SQL Editor trước khi dùng v1.2. SQL additive: thêm một cột mảng text có ràng buộc và giá trị mặc định rỗng, không xóa hoặc thay đổi khẩu vị cũ, kho, lô và chat. Có thể chạy lại an toàn. Marker schema_version_v12() trả 12; RLS 46 bảng giữ nguyên. Không chạy lại 01–10.

Dừng server cũ. Tải ZIP bản mới, giải nén vào thư mục mới, chép riêng .env và supabase-ca.crt; chạy npm.cmd ci, npm.cmd run build, npm.cmd run check:config rồi npm.cmd start. Chỉ chạy demo khi dùng dữ liệu giả lập. Nếu chạy thật xóa BEPNHA_LOCAL_DEMO và LOCAL_TEST_MODE. Duy trì TLS, không commit key, không in credential.

## Thao tác/demo
1. Cài đặt → Khẩu vị → Nhóm cần tránh đã lưu: chọn cá/chế phẩm cá, hải sản (bao gồm cá) hoặc không ăn cay (ớt, tiêu và gia vị cay). Lưu. Chọn riêng nguyên liệu trong phần phía dưới. Không thích chỉ giảm điểm; cần tránh/dị ứng loại món. Mục Cá hoặc Ớt chung đã lưu từ v1.1 mở rộng theo nhóm, mục cá hồi riêng không mở rộng.
2. Gợi ý món: chọn mục tiêu, số phần, thời gian và người cùng ăn (bao gồm người lập kế hoạch như bản cũ). Có thể kiêng thêm lần này mà không sửa hồ sơ. Nguyên liệu có tên nhóm cần tránh bị loại. Công thức nhắc nhóm trong cách làm nhưng thiếu dòng nguyên liệu, chế phẩm/gia vị chưa rõ (kể cả chế phẩm chay chưa xác minh) đưa vào mục cần kiểm tra, không xếp hạng và không lên món từ đó. Món còn lại là “không phát hiện theo dữ liệu công thức”, không bảo đảm an toàn/chống nhiễm chéo.
3. Chatbot: nhập “Hôm nay nấu cho 3 người, không cá, không cay, dưới 30 phút”. Kiểm tra checkbox điều kiện theo lượt, bỏ/chọn lại, xem kết quả. Từ khóa đặc thù như cà rốt hoặc cá hồi có thể khớp nguyên liệu trong danh mục, hiển thị chip sửa/xóa. Không tự lưu điều kiện lượt hỏi. Bộ nhận diện giới hạn từ khóa tiếng Việt/có thể thiếu diễn đạt mới; sửa bộ lọc trước khi gửi.
4. Thực đơn → gợi ý kế hoạch: cùng điều kiện lọc, chọn người cùng ăn, tạo nháp; không tự trừ kho. Công thức nhập/AI tự tạo vẫn cần kiểm tra lại thành phần và định lượng; thêm món thủ công là thao tác riêng, không chứng nhận phù hợp dị ứng.

## Kiến trúc và hạn chế
- shared/dietary.mjs: từ vựng nhóm, quy tắc matching có ranh giới từ, phân biệt cá/cà, nhóm/ID riêng và bước nấu. Không phải cơ sở dữ liệu thành phần/độ cay đã được chứng nhận, có thể thiếu tên hoặc phân loại hơi bảo thủ.
- server/recommendations.mjs loại trước khi chấm điểm; ranked và nearMatches dùng cùng tập đủ điều kiện. API trả dietaryGroups, excludedCount, needsReview, temporaryFoodNames. Dữ liệu chọn người dùng được giới hạn thành viên đang hoạt động trong kho.
- user_preferences.dietary_groups lưu riêng theo tài khoản; endpoint PUT /me/dietary-groups chỉ ghi tài khoản xác thực. Tạm thời không ghi profile.
- Gemini: API sinh văn bản đã kết nối trong server/ai-chat.mjs. Dùng dữ kiện đã lọc, giới hạn đề xuất món theo công thức khi có điều kiện loại trừ, chặn văn bản chứa nhóm/food name cần tránh và fallback thuật toán. Không thể đảm bảo LLM nhận diện mọi cách gọi/vi phạm; card công thức đã lọc là phần đáng tin cậy hơn, không phải đảm bảo dị ứng.
- Không gửi kho/dữ liệu riêng tư thật vào Gemini miễn phí. Xem GEMINI_DEVELOPER_TEST.md để đặt key riêng trên PC và chạy demo synthetic 18+ / loopback, có đồng ý từng lượt, không billing nếu chưa cho phép. Key thật chưa được cung cấp, CI chỉ dùng provider fixture.

## Kiểm thử
Chạy npm test, npm run test:dietary (HTTP thật + PGlite cô lập), npm run test:upgrade. CI chạy cả hồi quy cũ và kiểm tra browser. Không cộng số lượt cũ và lần chạy lại. Kịch bản trước sửa 11/14; các ca DIET-05, 06, 13 tái hiện lỗi ban đầu và là tiêu chí phát hành. Không test trên dữ liệu thật của người dùng.
