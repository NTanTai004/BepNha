# Bếp Nhà v1.1 — kho gia đình và quyền người dùng

## Thay đổi nghiệp vụ

- Khi một chủ kho cá nhân chọn **Cài đặt → Không gian gia đình → Tạo gia đình mới**, hộp thoại yêu cầu xác nhận rõ rằng kho hiện tại, lịch sử, thực đơn (gồm tên món và lượng nguyên liệu của bữa đã lên lịch từ công thức riêng), danh sách mua sắm và công thức chia sẻ sẽ trở thành dữ liệu chung. Nội dung công thức riêng và bước nấu gốc vẫn giới hạn theo tài khoản. Không tự chuyển đổi nếu chưa xác nhận.
- Máy chủ đổi loại của **cùng một** không gian, giữ nguyên `space.id`, dữ liệu/định danh lô hàng, chủ hộ và toàn bộ lịch sử. Không nhân bản kho. Tạo phòng chat và liên kết chủ hộ trong cùng giao dịch. Thử lại với cùng yêu cầu không tạo thêm nhóm.
- Thành viên được mời vẫn giữ kho cá nhân trước đó; việc gia nhập không nhập hoặc chuyển dữ liệu của họ sang nhà khác. Thành viên chỉ xem tin nhắn trong khoảng tham gia hiện tại; rời rồi gia nhập lại không được xem tin cũ.
- Sở thích/thực phẩm cần tránh/dị ứng của mỗi tài khoản lưu riêng. Tìm kiếm và chọn nhiều thực phẩm cùng lúc trong Cài đặt, lưu nguyên tử một lần. Danh mục chọn và lịch sử khẩu vị chỉ hiện thực phẩm chung/quyền đọc còn hiệu lực.
- Không còn khu vực hay API quản trị toàn hệ thống. Chủ nhà quản lý thành viên trong nhà mình; nhãn role lịch sử trong SQL vẫn giữ nguyên để không làm hỏng dữ liệu và tệp kiểm thử cũ, nhưng không trao quyền quản trị ứng dụng và không vượt kiểm tra membership. Quyền ghi danh mục mẫu/thực phẩm chung/công thức chung thuộc người quản lý migration cơ sở dữ liệu ngoài ứng dụng.

## Migration

Chạy `database/09_v11_household.sql` bằng chủ sở hữu migration **sau 03** (và sau 07/08 nếu nâng cấp đồng bộ). Không phải script tạo lại schema, không tự chuyển kho đã có. Migration thêm hàm `bep_nha.convert_personal_to_household(uuid,uuid,text,text)`, điều chỉnh bootstrap, thu hồi quyền ghi danh mục công khai/phòng ngừa ghi vào dữ liệu mẫu và các quyền admin không sử dụng. Không chạy seed demo trên Cloud.

API:
- `POST /spaces`: `{"kind":"household","name":"Gia đình","convert_space_id":"<UUID kho cá nhân của chủ hộ>","confirm_share":true}`. Trả lại ID hiện có; thiếu xác nhận trả 422; người không phải chủ hộ trả 403.
- `PUT /spaces/:space/preferences/foods`: `{"food_ids":["<UUID>","<UUID>"],"preference":"like"}` (1–100 ID không trùng). Hỗ trợ `food_id` đơn lẻ cho tương thích. Từ chối toàn bộ yêu cầu khi chứa một thực phẩm ngoài phạm vi hoặc không hợp lệ.

## Nghiệm thu thủ công

1. Nhập 100 g gạo vào kho cá nhân, lưu ảnh màn hình và lịch sử.
2. Tạo gia đình, kiểm tra nút tạo bị vô hiệu hóa khi chưa xác nhận; xác nhận sau khi đọc nội dung. Kiểm tra tên kho mới, vẫn 100 g và cùng lịch sử. Tạo chat ngay, gửi tin thử.
3. Mời tài khoản thứ hai; kiểm tra họ đọc kho chung nhưng chỉ đọc tin nhắn sau lúc gia nhập. Kho riêng của họ không mất. Thu hồi và mời lại; không đọc tin cũ.
4. Chọn hai thực phẩm khẩu vị bằng tìm kiếm riêng và lưu một lần; kiểm tra hai lựa chọn lưu được và không đổi khẩu vị tài khoản khác.
5. Kiểm tra các trang Cài đặt không có mục quản trị. Tài khoản thường/chủ nhóm không thấy endpoint admin.

Thông báo Auth đã được dịch sang tiếng Việt theo loại lỗi (kết nối, API key, chưa xác minh, sai mật khẩu, hạn mức gửi email, SMTP). Không tắt xác minh email, không giả lập OTP. Việc nhận email thật vẫn cần Supabase/SMTP hợp lệ; link xác minh chạy local phải trở lại máy tính dùng để thử nghiệm.
