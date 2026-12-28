# Bằng chứng kiểm thử Cloud runtime - 28/12/2026 (ICT)

- Runner: GitHub Actions Ubuntu, Node.js 22, workflow_dispatch trên main.
- [Run 1](https://github.com/NTanTai004/BepNha/actions/runs/52211042088), commit fc613ac: lỗi SELF_SIGNED_CERT_IN_CHAIN trước đăng nhập; không tắt kiểm chứng TLS.
- [Run 2](https://github.com/NTanTai004/BepNha/actions/runs/52211301233), commit cd2c5fc: xác minh CA và đăng nhập SQL qua TLS thành công, smoke kiểm tra quyền bị lỗi 42501 khi phân giải auth.users theo tên trong schema không cấp USAGE. Sửa truy vấn metadata theo OID, không mở quyền.
- [Run 3](https://github.com/NTanTai004/BepNha/actions/runs/52211490884), commit 157ff7f7be188504851fa09f0ab6a65fcabfc849, job 161456232662: SUCCESS, 34 giây. Kiểm thử CA chính thức qua SHA-256, driver/Auth 10 PASS, 0 FAIL, 3 SKIP; Express non-demo health PASS.

## Trích log kết quả run 3 (UTC)
```
2026-12-28T02:43:10.4737429Z /tmp/supabase-prod-ca-2021.crt: OK
2026-12-28T02:43:10.5386747Z PASS Auth config
2026-12-28T02:43:11.7528031Z PASS Auth health HTTPS
2026-12-28T02:43:12.6579454Z PASS Auth email verification remains enabled
2026-12-28T02:43:13.5519177Z PASS Auth rejects missing bearer token
2026-12-28T02:43:13.5520590Z SKIP Auth email delivery/password reset (requires dedicated mailbox fixture)
2026-12-28T02:43:13.5535542Z PASS Database config
2026-12-28T02:43:14.8416043Z PASS Remote PostgreSQL login + verified TLS
2026-12-28T02:43:15.0558689Z PASS Runtime role security and grants
2026-12-28T02:43:15.2816324Z PASS Cloud PostgreSQL version / RLS / reference data
2026-12-28T02:43:15.4941030Z PASS Remote runtime rejects raw group chat query
2026-12-28T02:43:15.7056041Z PASS Remote runtime rejects direct lot UPDATE
2026-12-28T02:43:15.7057188Z SKIP Synthetic write/rollback (set CLOUD_SMOKE_WRITE=1 on authorized database)
2026-12-28T02:43:15.7058310Z SKIP Runtime idempotency / FEFO via actual authenticated API (requires dedicated authenticated synthetic fixture)
2026-12-28T02:43:15.9124892Z SUMMARY PASS=10 FAIL=0 SKIP=3
2026-12-28T02:43:20.9812201Z PASS Express /api/health: status=ok database=supabase
```

## Thu hồi sau kiểm thử

- Login tạm chỉ kế thừa nhóm backend, không superuser/bypass RLS, giới hạn 4 kết nối, hết hạn tự động. Sau run, bỏ LOGIN/mật khẩu, thu hồi membership, kết thúc kết nối của đúng role tạm và xóa role.
- Supabase SQL Editor: temporary_login_removed = true, app_login_preserved = true, worker_login_preserved = true.
- GitHub Settings → Actions secrets xác nhận "This repository has no secrets." Cả ba secret tạm đã xóa. Không thay đổi schema, dữ liệu người dùng, RLS, Data API hoặc cài đặt xác minh email; không nâng gói trả phí.
- Cổng HTTP chỉ bind loopback trong CI; không phải URL sản phẩm production. Email thực tế, đăng nhập/ghi nghiệp vụ qua tài khoản Auth thật, storage, push thiết bị thật và Gemini chưa nghiệm thu. 4 thông qua Auth HTTPS trùng phạm vi báo cáo trước, không cộng lại vào tổng 183 local hay 67 SQL Editor.
