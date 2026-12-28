# Chạy Bếp Nhà v1.1 trên Windows

## Cập nhật từ bản 1.0.1 đang sử dụng

1. Dừng server bằng Ctrl+C. Sao lưu thư mục mã nguồn và file cấu hình .env riêng tư trong máy. Không tải lên GitHub, không chia sẻ ảnh chứa thông tin bí mật.
2. Tải mã nguồn v1.1 từ repository, giải nén vào thư mục mới. Mở đúng thư mục chứa package.json (ZIP giải nén có thể tạo thư mục lồng nhau).
3. Chép **chỉ** file .env và chứng thư CA từ bản cũ sang bản mới. Nếu đã lỡ điền mật khẩu vào .env.example, khôi phục template từ mã nguồn sạch; không commit bí mật.
4. Nếu đang sử dụng Supabase đã tạo schema, áp dụng migration 07–10 hoặc file nâng cấp một transaction upgrade_v11_guarded.sql được ghi ở README sau khi sao lưu/kiểm tra, không chạy lại 01–06 hoặc script demo trên Cloud.
5. Trong terminal PowerShell VS Code, chạy lần lượt:

```powershell
node -v
npm.cmd ci
npm.cmd run build
npm.cmd run check:config
Remove-Item Env:BEPNHA_LOCAL_DEMO -ErrorAction SilentlyContinue
Remove-Item Env:LOCAL_TEST_MODE -ErrorAction SilentlyContinue
npm.cmd start
```

Mở http://127.0.0.1:3000/api/health. Phải thấy `{"status":"ok","database":"supabase"}`, rồi mở http://127.0.0.1:3000 trên Chrome/Edge. Node.js tối thiểu 22.18; không cần cài PostgreSQL.

## Cấu hình nếu chưa có .env

* Copy-Item .env.example .env, mở đúng file .env (không phải .env.example).
* SUPABASE_URL lấy từ project Connect; SUPABASE_ANON_KEY lấy Publishable hoặc anon key. Không dùng secret/service_role.
* DATABASE_URL là kết nối Session pooler cổng 5432 với login hạn chế quyền kế thừa bep_nha_backend, không dùng postgres. Mật khẩu có ký tự đặc biệt phải percent-encode. Không đưa mật khẩu vào chat hay commit.
* Tải CA từ Database Settings của chính dự án. Lưu tên supabase-ca.crt trong thư mục chứa package.json, đặt DATABASE_CA_FILE=./supabase-ca.crt. Tham khảo [hướng dẫn kết nối Postgres chính thức](https://supabase.com/docs/guides/database/connecting-to-postgres).
* Có thể tạm đặt đường dẫn tuyệt đối trong terminal PowerShell: `$env:DATABASE_CA_FILE = (Resolve-Path '.\supabase-ca.crt').Path`.
* Nếu từng dán mật khẩu SQL vào chat, đổi đúng mật khẩu của restricted login trong SQL Editor, cập nhật .env và dừng/chạy lại server (pool cũ cần được đóng). Không đổi mật khẩu quản trị database nếu không cần.
* Không bật Data API; ứng dụng dùng Express kết nối trực tiếp PostgreSQL và Supabase Auth.

## Xử lý lỗi thường gặp

| Lỗi | Cách xử lý |
|---|---|
| npm EUSAGE / package.json ENOENT | Đứng sai thư mục. Test-Path package.json và Test-Path package-lock.json phải True. |
| SUPABASE_ANON_KEY | Không phải key công khai hợp lệ hoặc chưa điền giá trị. |
| Auth Failed to fetch | Kiểm tra URL mà ứng dụng thực sự đọc bằng npm.cmd run check:config, không dùng URL mẫu. |
| ENOTFOUND | Kiểm tra host Session pooler, không dùng host trong template. |
| SELF_SIGNED_CERT_IN_CHAIN | Tải đúng CA chính thức và set DATABASE_CA_FILE; tuyệt đối không tắt TLS. |
| 28P01 | Kiểm tra password/login SQL hạn chế; không dán connection string vào chat. |
| email rate limit exceeded | Built-in SMTP giới hạn gửi; không liên tục bấm đăng ký. Kiểm tra account đã verified hay chưa; có thể dùng một tài khoản thử tạo trong Auth Users, Auto Confirm User cho riêng tài khoản thử để test nghiệp vụ. Không tắt xác minh email toàn hệ thống. |

Nếu khởi động nhưng vẫn lấy cấu hình cũ: dừng server, kiểm tra nội dung .env thực sự thuộc thư mục hiện tại, xóa riêng những biến môi trường trùng (Remove-Item Env:SUPABASE_URL -ErrorAction SilentlyContinue; tương tự DATABASE_URL/SUPABASE_ANON_KEY nếu cần), chạy check:config và khởi động lại. Script không in bí mật, kiểm tra hình thức chứ không chứng minh đúng mật khẩu hoặc kết nối thật.

Authentication → URL Configuration: Site URL và Redirect URL đúng origin http://127.0.0.1:3000. Link email mở từ thiết bị khác không thể chuyển hướng về máy đang chạy loopback; kiểm tra tài khoản verified trong dashboard rồi quay lại máy tính đăng nhập. Hosted signup/reset với mọi email cần SMTP thật; tài khoản Auto Confirm chỉ nghiệm thu đăng nhập/nghiệp vụ, không chứng minh email gửi thật. Xem [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

Sau khi đăng nhập thành công, thử nhập 100g gạo, xác nhận, tải lại, tắt/chạy lại server và kiểm tra lô vẫn tồn tại. Đây là bài kiểm tra lưu dữ liệu Cloud thực tế đầu tiên. Chỉ sử dụng dữ liệu thử và không chia sẻ bí mật trong ảnh.
