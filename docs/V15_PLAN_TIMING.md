# Bếp Nhà v1.5 — gợi ý thực đơn theo thời điểm

## Sử dụng

Vào **Thực đơn → Gợi ý kế hoạch**:

- **Tối nay**: đúng ngày hôm nay theo múi giờ kho, bữa tối.
- **Ngày mai**: mặc định ba bữa của ngày mai, có thể bỏ bữa không cần.
- **Ngày / bữa cụ thể**: chọn ngày và bữa sáng/trưa/tối; xem tên thứ và ngày để chọn ví dụ sáng thứ Sáu.
- **Cả tuần**: chọn ngày bắt đầu, 7 ngày liên tiếp, ba bữa mặc định (tối đa 21 bữa).
- **Số ngày tùy chọn**: chọn ngày bắt đầu, 1–7 ngày và các bữa muốn gợi ý. Hạn chế ngày kết thúc trong 90 ngày tới.

Mục tiêu, số phần, khẩu vị và nhóm kiêng của người cùng ăn vẫn được áp dụng. Chọn **Tạo gợi ý** để xem bản nháp, không gọi mô hình bên ngoài. Có thể đổi món hợp lệ, ngày/bữa, phần ăn hoặc bỏ dòng trước khi chọn **Lưu kế hoạch nháp**. Sau khi sửa, dự kiến kho cũ được ẩn vì không còn chính xác. Từ nháp, có thể kích hoạt thực đơn theo cách cũ; hiện ngày/tuần tương ứng với ngày bắt đầu đã chọn.

Hệ thống mô phỏng dùng lượng nguyên liệu tuần tự theo ngày và bữa, ưu tiên lô FEFO còn đủ điều kiện theo ngày món, tính cả bữa dự kiến đang hoạt động trước/cùng bữa; không tính nháp chưa kích hoạt hoặc bữa quá khứ. Chọn món đủ/giá trị theo tồn kho trước, ưu tiên đa dạng trong nhóm cùng mức đủ/thiếu, vẫn dùng mục tiêu và bộ lọc đã chọn. Giá trị chỉ là **ước tính**, không giữ chỗ nguyên liệu hoặc trừ kho. Nếu mục tiêu không mua thêm không đủ nguyên liệu chắc chắn để lấp tất cả bữa, các bữa còn thiếu được ghi rõ, không tự bịa công thức. Định lượng thiếu được hiển thị để kiểm tra. Khi người dùng thực sự nấu, quy trình xác nhận và FEFO ghi kho vẫn như cũ.

## Backend và SQL

- `POST /spaces/:space/meal-plan-suggestions` nhận `start_on` (YYYY-MM-DD), `days` (1–7), `slots` (1–3 bữa không trùng), mục tiêu/khẩu phần/người ăn/nhóm kiêng. Chủ hoặc thành viên có quyền sửa mới dùng được. Khóa không gian trong transaction để tính nhất quán, chỉ READ + dự kiến trong bộ nhớ; **không INSERT/UPDATE kho, ledger, kế hoạch**.
- API lấy ngày hiện tại bằng SQL `local_day(space)`, không lấy ngày theo UTC. Frontend lấy ngày hiện tại trong phản hồi `/meal-plans` và định dạng theo múi giờ không gian.
- Khi người dùng xác nhận, `/meal-plans/with-entries` lưu một plan nháp in transaction, kiểm tra tất cả ngày nằm trong phạm vi. 1 ngày dùng `day`, 7 ngày dùng `week`, 2–6 ngày dùng `custom` với `end_on` chính xác. Client cũ gửi day/week chỉ có start_on vẫn chạy như trước. DB trigger đã có ngăn bữa vượt phạm vi.
- Migration **12_v15_spaces.sql** đã chứa mở rộng hai CHECK constraints của bảng `meal_plans`, không thêm bảng/cột, không sửa/xóa plan hoặc snapshot hiện có; chạy lại được. Người dùng đã ở schema 12 chỉ thực hiện migration 12 đầy đủ một lần trước dùng v1.5.

## Kiểm thử

- `node --test tests/v15-plan.test.mjs`: HTTP SQL tạm, giờ kho Honolulu, tối nay/ngày mai/sáng ngày cụ thể/7 ngày/3 ngày; hết hạn theo ngày và phân bổ nhiều bữa/plan hiện có, quyền/dietary/private recipe, dữ liệu không đổi trước và sau tạo/lưu nháp, từ chối ngày ngoài phạm vi, migration lặp lại giữ nguyên day/week/custom.
- `npm run build && node tests/v15-plan-browser.mjs`: Chromium 390px và 1440px, chọn thời điểm/bữa, 21 bữa tối đa, bỏ/chỉnh món hoặc phần ăn, lưu custom đúng 3 ngày và quay về lịch, giữ nguyên kho, đóng nháp không ghi DB.
- Kiểm thử chỉ trên dữ liệu tổng hợp, không xác minh vật lý mọi điện thoại hoặc dữ liệu Supabase thật.
