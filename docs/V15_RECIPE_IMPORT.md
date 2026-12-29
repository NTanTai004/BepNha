# Bếp Nhà v1.5 — nhập công thức bằng đường dẫn

Người dùng kiểm tra thực tế: OCR ảnh công thức không hoạt động và tách văn bản bỏ sót trường; nhập qua link phù hợp hơn. Vì vậy v1.5 bỏ hai phương thức tự động chưa đạt, không cố suy đoán dữ liệu.

## Luồng giữ lại

1. Gợi ý món → Công thức riêng → Nhập công thức từ đường dẫn.
2. Dán URL HTTPS công khai của trang có metadata Schema.org Recipe JSON-LD. App không hỗ trợ mọi website. Không truy cập địa chỉ riêng, URL có thông tin đăng nhập, cổng lạ; địa chỉ công khai được kiểm tra và khóa cho kết nối, redirect kiểm tra lại. Bỏ query/fragment; không gửi yêu cầu tới Gemini để nhập link.
3. Bấm Tạo bản nháp từ nguồn. Tên, khẩu phần, thời gian, nguyên liệu, đơn vị và bước nấu được điền theo cấu trúc thực sự đọc được. Lượng mơ hồ, món chưa khớp danh mục và trường thiếu cần người dùng sửa/nhập; không tự suy đoán. Link không hỗ trợ trả thông báo rõ và giữ nội dung form hiện tại.
4. Kiểm tra, chọn hoặc tạo nguyên liệu cần bổ sung, nhập tay các trường còn thiếu; bấm Lưu công thức hoặc Lưu và lên món. Có thể bỏ qua URL và tự tạo công thức bằng biểu mẫu. Hủy nháp không thay đổi kho hay công thức.
5. Chỉnh sửa/xóa logic công thức cũ, lịch sử thực đơn, gợi ý món, công thức riêng/chung và ảnh thực phẩm do người dùng chọn giữ nguyên. Không có migration SQL cho việc rút 2 phương thức.

API `POST /spaces/:space/recipe-import` chỉ hỗ trợ `{"method":"url","url":"https://..." }`. Các client cũ gửi `text`, `photo`, `image` hoặc `ocr` nhận HTTP 410 `RECIPE_IMPORT_RETIRED` với hướng dẫn nhập link/thủ công. Kiểm tra quyền kho trước khi xử lý, không chạy parser cũ hoặc gọi provider cho phương thức đã rút. URL giới hạn 4 lần/phút mỗi tài khoản và 24 lần/phút toàn tiến trình, tách khỏi hạn mức AI chat.

Bỏ Tesseract và dữ liệu ngôn ngữ khỏi dependency/lockfile, không tạo OCR assets. Khi nâng cấp từ thư mục cũ, script chuẩn bị build xóa duy nhất thư mục asset OCR sinh tự động `public/ocr` (không phải ảnh người dùng hoặc dữ liệu riêng). Chạy `npm ci` một lần để đồng bộ lock mới, `npm run build`, `npm start`. Không cần key OCR hay cài thêm dịch vụ.

## Nghiệm thu

- Kiểm thử `tests/v11-recipes.test.mjs`, nhóm V15-QA-01 trong `tests/v11-integration.mjs`: URL công khai fixture qua đường vận chuyển DNS/TLS giả lập riêng của test; thực thi parser, phân quyền, endpoint thật và dữ liệu SQL tạm. Định lượng rõ, dữ liệu thiếu, URL không cấu trúc, SSRF/redirect, HTTP 410 và không ghi kho/công thức trước xác nhận.
- `tests/v11-browser.mjs`: ca V15-UI-R01/R02 thay thế hai ca text/OCR v1.1 đã ngừng; mở link, sửa nguyên liệu thiếu, lưu và lên món; mobile hủy nháp/nhập thủ công khi lỗi trang. Bằng chứng chỉ dùng website giả lập có metadata, không khẳng định mọi website hay kết nối trực tiếp website bên thứ ba.
- Kiểm thử công thức thủ công và CRUD vẫn chạy trong cùng suite. Không xóa dữ liệu người dùng hoặc tự truy cập website thật trong nghiệm thu.
