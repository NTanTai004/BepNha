# Bếp Nhà v1.5 — quản lý không gian

## Thay đổi

- Một tài khoản chỉ **sở hữu tối đa một không gian hoạt động** (cá nhân hoặc gia đình). Vẫn có thể tham gia nhiều không gian do người khác mời. Chuyển kho cá nhân thành gia đình giữ nguyên ID và dữ liệu; không tạo thêm.
- Trong Cài đặt → Không gian gia đình → Không gian bạn sở hữu, chủ sở hữu có thể chọn từng kho để **xóa khỏi danh sách hoạt động**. Hộ gia đình cũng mất quyền truy cập khi chủ sở hữu xác nhận; mã mời chưa sử dụng bị thu hồi. Chat, kho, kế hoạch, công thức và AI gắn với không gian cũ không còn truy cập được. Các không gian khác, tài khoản, thiết lập và khẩu vị toàn cục không bị thay đổi.
- Đây là **xóa logic** (lưu trữ lịch sử trong DB), không phải xóa dữ liệu vĩnh viễn. Không có tự khôi phục trong giao diện. Không tự động xóa các không gian trùng từ phiên bản cũ: chủ sở hữu chọn kho cần giữ. Nếu đã có nhiều kho sở hữu, vẫn có thể truy cập/xóa từng kho nhưng chưa thể tạo thêm.
- Khi không còn không gian sở hữu, người dùng có thể tạo một kho cá nhân mới, rỗng. Nếu không còn tham gia không gian nào, màn hình chào cho phép tạo kho hoặc tham gia bằng mã mời. Không tự tạo lại kho đã xóa khi tải trang/đăng nhập.
- Thành viên thông thường không xóa được kho của chủ hộ. API xác thực người dùng, yêu cầu xác nhận, khóa cùng thứ tự với chuyển đổi/tạo kho. SQL chặn tạo đồng thời cả ở chức năng có quyền giới hạn và trigger bảng. Kho đã xóa không được mở lại qua API; thao tác xóa lặp lại cùng ID không ảnh hưởng kho mới.

## Nâng cấp CSDL

Dừng ứng dụng đang chạy và sao lưu trước khi nâng cấp. Với CSDL **đã chạy migration 11** (v1.2–v1.4), sử dụng SQL Editor của Supabase chạy đúng một file `database/12_v15_spaces.sql`. Không chạy lại 01–11 hay seed demo trên Cloud. File là một transaction, có thể chạy lại; không tự archive/xóa tài khoản hoặc kho nào. Marker `bep_nha.schema_version_v15()` trả 15. Cùng file migration này bổ sung phạm vi thực đơn 2–6 ngày, giữ nguyên kế hoạch cũ; xem [gợi ý theo thời điểm](V15_PLAN_TIMING.md). CSDL mới chạy 01–04, 06–12 theo README. Giữ nguyên `.env`, CA chứng thực và phân quyền backend hạn chế; không sử dụng login postgres trong app.

Migration đổi chỉ mục cá nhân thành chỉ mục kho **hoạt động**; trigger tuần tự hóa việc tạo theo chủ sở hữu và ngăn chuyển quyền hoặc mở lại kho đã archive. Nếu khi áp dụng không có dữ liệu trùng, sẽ tạo thêm chỉ mục unique trên mọi kho hoạt động của chủ. Nếu có kho trùng cũ, không buộc xóa dữ liệu để cài chỉ mục; trigger vẫn chặn tạo thêm. Sau khi chủ tự xử lý trùng, có thể chạy lại migration để bổ sung unique index.

Kiểm tra không lấy tên/tài khoản thật:
```sql
SELECT bep_nha.schema_version_v15() AS version;
SELECT count(*) AS owners_with_legacy_duplicates FROM (
 SELECT owner_id FROM bep_nha.spaces WHERE archived_at IS NULL GROUP BY owner_id HAVING count(*)>1
) s;
```

## Kiểm thử

- `node --test tests/v15-spaces.test.mjs`: dữ liệu fixture, chặn tạo lần hai, quyền xóa, xác nhận, thu hồi thành viên/mã mời, ẩn AI/lịch sử và thông báo; giữ số lượng kho/lịch sử và migration dữ liệu trùng cũ.
- `node tests/qa-realtime.mjs`: RT-05 kiểm tra thu hồi đăng ký Socket.IO của cả chủ sở hữu và thành viên sau khi xóa không gian.
- `npm run build && node tests/v15-spaces-browser.mjs`: Chromium giả lập 320px và 390px, xóa/hủy, tạo kho, tải lại, tham gia hộ, xóa kho không được chọn, đổi kho sau thu hồi.
- `npm test --prefix tests/native-runtime`: NATIVE-DRV-09 chạy hai giao dịch PostgreSQL riêng, kiểm tra giao dịch thứ hai đợi khóa rồi bị từ chối nếu kho mới đã tạo, kể cả khi kho trùng lịch sử chưa cho phép thêm unique index tổng.
- Các phép kiểm thử trên chỉ dùng CSDL tạm và tài khoản tổng hợp. Không phải kiểm thử trên dữ liệu thật Supabase, thiết bị iOS/Android thật hay thông báo Web Push thực tế.
