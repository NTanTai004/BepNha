# Kiểm thử driver PostgreSQL native + TLS (tùy chọn)

Từ thư mục gốc project, cài dependencies chính `npm ci`, sau đó:
```sh
cd tests/native-runtime
npm ci
npm test
```
Yêu cầu Node.js >= 22, OpenSSL, môi trường có thể khởi động PostgreSQL native non-root với kết nối loopback. Test tạo riêng cụm PostgreSQL 17.12 tạm thời và tự dọn; sử dụng TLS có CA fixture, vai trò runtime hạn chế, HTTP Auth endpoint giả lập; không kết nối Supabase thật và không tải dữ liệu cá nhân. Không chạy như root. Nếu trình cài npm chặn postinstall, script dùng autoRehydrateSymlinks của embedded-postgres.
