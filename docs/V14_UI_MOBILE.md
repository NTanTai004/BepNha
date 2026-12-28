# Bếp Nhà v1.4 — nâng cấp giao diện và kiểm thử mobile

## Mục tiêu thiết kế
- Bếp Nhà giữ palette kem/xanh rừng/đất nung và toàn bộ nghiệp vụ đã chốt. Giao diện mới không tạo tài khoản, thay đổi kho, hay lên món tự động.
- Tham khảo bố cục hình ảnh và luồng thao tác ứng dụng [Mealime](https://www.mealime.com/), [KitchenPal](https://kitchenpalapp.com/), [AnyList](https://www.anylist.com/meal-planning), ví dụ onboarding [Food Recipe Login & Signup](https://dribbble.com/shots/27566634-Food-Recipe-Mobile-App-Login-Signup-UI-Design), [Foodie](https://dribbble.com/shots/27852083-Foodie-Recipe-Discovery-Meal-Planner-Culinary-App-UI), và nguyên tắc [Responsive web design basics](https://web.dev/articles/responsive-web-design-basics). Không sao chép logo, hình ảnh, mã nguồn hay giao diện nhận diện của các sản phẩm.
- Ảnh minh họa do công cụ sinh ảnh tạo riêng, không fetch ảnh ngoài khi chạy. Bộ 12 ảnh nguyên liệu WebP (thịt heo, cá, hành lá/tây, tỏi, sữa, dầu, muối, nước mắm, đường, nước, chuối) bổ sung 6 ảnh thực phẩm sẵn có; 3 ảnh món mẫu được giữ. Ảnh hero desktop/mobile và xác thực có phiên bản đúng kích thước, tải bất đồng bộ và lazy loading ở thẻ ngoài màn hình. Hình ảnh minh họa **không** xác định loại thực phẩm, hạn dùng, dị ứng hay chất lượng thực tế.
- Tải mã JavaScript cho trang thực đơn/gợi ý, chat, thống kê/cài đặt khi mở lần đầu; không tải Socket.IO chat ngay ở màn hình đăng nhập.
- Chuyển trang nhẹ, hover chỉ cho thiết bị có chuột, hỗ trợ prefers-reduced-motion. Dữ liệu dashboard vẫn lấy từ kho hiện tại và tôn trọng cấu hình hiển thị widget.
- Trang xác thực có form responsive, hiện/ẩn mật khẩu, trạng thái đang xử lý, thông báo lỗi tiếng Việt, giữ nguyên Supabase Auth email verification/recovery và tài khoản demo.
- Layout tablet <=900px dùng nav dưới, bố cục thẻ 2–3 cột khi đủ rộng; điện thoại hẹp dùng một/vài cột theo màn hình. Tôn trọng notch/safe area, cỡ chữ trường nhập 16px trên mobile, mục chạm chính 44px, chat ngang tối ưu vùng cuộn và composer.
- Cải thiện ảnh danh mục công khai trong kho: trường stock_summary.space_id là ID kho, không phải ID sở hữu thực phẩm; chỉ food_space_id mới quyết định ảnh mặc định. Ảnh tùy chỉnh thực phẩm riêng vẫn theo quyền API.

## Riêng tư AI trong cùng hộ
- Mỗi conversation gắn user_id và space_id. API yêu cầu thành viên đang hoạt động và quyền sở hữu hội thoại; SQL read_ai_messages/append_ai_message kiểm tra chủ sở hữu.
- Hai người cùng hộ chia sẻ kho. AI lưu lịch sử, câu hỏi, kết quả riêng theo tài khoản. Chọn người ăn cùng chỉ hợp nhất quy tắc khẩu vị cần thiết; không kết hợp lịch sử AI. Chat nhóm vẫn hoàn toàn tách biệt.
- Test HTTP/PGlite mới dùng hai thành viên trong một hộ, thấy cùng lượng kho nhưng không thể đọc/gửi hội thoại của nhau; provider fixture kiểm tra lịch sử riêng, không gửi chat nhóm, thông tin tài khoản, hoặc ID.
- Gemini thật vẫn giới hạn local demo với key riêng và dữ liệu thử, không tự gửi dữ liệu Supabase thật. Không đổi điều này từ v1.3.

## Nâng cấp từ v1.3
- Không migration, không thay đổi cấu hình/secret. Sao lưu mã nguồn chỉnh riêng, giải nén gói cập nhật hoặc lấy main, chạy npm run build rồi npm start.
- Test: npm test; npm run test:mobile và npm run test:auth-ui (sau npm run build; cần Chromium Playwright). CI sử dụng dữ liệu hoàn toàn tổng hợp.
- Chromium desktop, portrait, tablet, landscape kiểm tra tất cả 8 trang, nhập thực phẩm, chi tiết lô, tạo/lên món và xác nhận nấu, checklist/xác nhận mua, chat gia đình, AI, offline PWA, và kiểm tra chiều rộng/target. Auth dùng HTTP fixture qua SDK thật; không gửi email hoặc tạo account thực.
- Chưa chứng minh iOS Safari, Android vật lý, việc cài PWA trên điện thoại thật, SMTP/đăng ký/reset email thật hay push trên thiết bị. Sau khi có bản deploy HTTPS, kiểm tra các bước đó trên thiết bị.
