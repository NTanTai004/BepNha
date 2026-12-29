# Cập nhật Bếp Nhà v1.4 → v1.5 trên Windows

## 1. Chuẩn bị

Dừng server Bếp Nhà bằng Ctrl+C. Mở PowerShell trong VS Code tại thư mục có `package.json` (không phải thư mục ZIP ngoài).

```powershell
Get-Location
node -p "const p=require('./package.json');p.name+' '+p.version"
```

Gói cập nhật **v1.4 → v1.5 chỉ dành cho phiên bản 1.4.0**. Nếu thấy bản khác, dùng đúng bản nâng cấp hoặc tải source đầy đủ. Sao lưu những file nguồn đã tự chỉnh sửa; giữ nguyên `.env`, chứng thư CA, dữ liệu riêng và ảnh người dùng. Không đưa các file đó lên GitHub.

## 2. Cập nhật mã nguồn

Sau khi tải ZIP cập nhật (chứa chỉ các file sửa/thêm), giải nén đè vào thư mục project. Ví dụ nếu ZIP được lưu trong Downloads:

```powershell
Expand-Archive "$env:USERPROFILE\Downloads\BepNha_cap_nhat_v1.4_len_v1.5.zip" -DestinationPath . -Force
Remove-Item .\scripts\prepare-ocr.mjs -ErrorAction SilentlyContinue
npm.cmd ci
npm.cmd run build
```

V1.5 bỏ OCR và dependency liên quan, vì thế cần `npm ci` một lần. Build tự dọn thư mục asset OCR sinh tự động `public/ocr`; không xóa ảnh người dùng. Không xóa file `.env`.

## 3. CSDL

V1.5 cần duy nhất migration `database/12_v15_spaces.sql` từ schema v1.2–1.4. Migration bổ sung quản lý một không gian sở hữu hoạt động, soft archive và hỗ trợ kế hoạch 2–6 ngày. Không tự xóa hay gộp dữ liệu cũ. Nếu Dot đã áp dụng migration vào đúng project Supabase của bạn, **không cần chạy lại**. Kiểm tra qua SQL Editor:

```sql
SELECT bep_nha.schema_version_v15();
```

Kết quả phải là 15. Nếu hàm chưa tồn tại, mở SQL Editor đúng project, kiểm tra backup và chạy toàn bộ file migration 12 một lần. Không chạy lại 01–11 hoặc seed demo. Không dùng login postgres để khởi động ứng dụng.

## 4. Bật AI cục bộ

Xem [hướng dẫn Ollama](OLLAMA_LOCAL_AI.md). Tóm tắt: cài Ollama chính thức trên Windows, tải `qwen3:4b-instruct`, model khoảng 2,5 GB; nếu máy yếu dùng `qwen2.5:1.5b` (~986 MB). Tắt cloud và giữ tiến trình Ollama trên loopback trong PowerShell riêng. Thêm ba dòng vào `.env` riêng, không thay đổi thông tin Supabase:

```dotenv
OLLAMA_ENABLED=1
OLLAMA_NO_CLOUD=1
OLLAMA_MODEL=qwen3:4b-instruct
```

Dùng đúng tên model đã tải. `OLLAMA_NO_CLOUD` trong file Bếp Nhà không tự thay đổi Ollama; phải khởi động Ollama cloud-off riêng. Chạy `npm.cmd run test:ollama:live` để kiểm tra một câu hỏi giả lập, không dùng CSDL. Nếu cần thử độc lập cả luồng chatbot + bản nháp, đặt `$env:OLLAMA_NO_CLOUD='1'` và `$env:OLLAMA_MODEL='qwen3:4b-instruct'` trong terminal rồi chạy `npm.cmd run test:ollama:demo`; bài kiểm thử dùng CSDL giả lập mới, không đọc `.env` thật.

## 5. Chạy Bếp Nhà

```powershell
Remove-Item Env:BEPNHA_LOCAL_DEMO -ErrorAction SilentlyContinue
Remove-Item Env:LOCAL_TEST_MODE -ErrorAction SilentlyContinue
npm.cmd run check:config
npm.cmd start
```

Mở http://127.0.0.1:3000, đăng nhập tài khoản của bạn. Kiểm tra http://127.0.0.1:3000/api/health là `supabase`. Trợ lý sẽ hiện **AI cục bộ tự động** khi cấu hình đã bật; tin thành công hiện **AI cục bộ · gợi ý tham khảo**. Chờ lượt đầu tải model; nếu chưa chạy Ollama, sai model, bận hoặc timeout, app ghi ngắn gọn nguyên nhân và trả thuật toán kho. Không có cuộc gọi Gemini khi dùng kho thật.

Nếu vẫn thấy UI cũ, đóng tab, tải lại bằng Ctrl+F5; PWA có shell cache mới, không cache nội dung nhạy cảm. Không tắt TLS nếu gặp lỗi chứng thư; giữ `DATABASE_CA_FILE=./supabase-ca.crt`.

## 6. Thử các chức năng vừa nâng cấp

- Cài đặt → quản lý không gian sở hữu, thử xóa một kho rỗng thử nghiệm sau xác nhận. Không xóa kho chứa dữ liệu cần giữ. Một tài khoản có thể sở hữu một không gian hoạt động; vẫn tham gia những không gian được mời. Nếu đang có nhiều kho từ bản cũ, chúng vẫn xuất hiện để chủ sở hữu xử lý, không tự xóa.
- Gợi ý món → Công thức riêng → nhập URL có Recipe JSON-LD. Không còn OCR/dán văn bản tự động. Nếu link không hỗ trợ, nhập tay biểu mẫu.
- Trợ lý → nhập “Tạo công thức mới từ gạo và cà rốt cho 2 phần”. Chọn **Kiểm tra và lưu công thức**, xác nhận sửa tên, lượng, thành phần, số phần, thời gian và bước nấu. Chỉ khi bấm Lưu mới có trong thư viện; chỉ xác nhận nấu mới trừ kho.
- Thực đơn → Gợi ý kế hoạch → chọn Tối nay / Ngày mai / Ngày hoặc bữa cụ thể / Cả tuần / Số ngày tùy chọn. Kiểm tra kết quả và chỉnh sửa rồi lưu nháp; không tự trừ kho.
