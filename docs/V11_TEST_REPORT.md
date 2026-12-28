# Bếp Nhà v1.1 — báo cáo kiểm thử và phát hành

Ngày: 28/12/2026 (giờ Việt Nam). Mã nguồn được kiểm thử: **dca79f58c1514237621542243b1a3df7968b085d** (tree 42aa3107b76f10051c7442f531c76f38f9791da0). [CI phát hành](https://github.com/NTanTai004/BepNha/actions/runs/52250101101) là lần chạy hoàn chỉnh trên đúng commit này; [CI main](https://github.com/NTanTai004/BepNha/actions/runs/52251483524) chạy lại cùng SHA cũng 4/4 SUCCESS và cùng 244/244 ca/nhóm. Không cộng các lần chạy lại.

## Phạm vi và sửa lỗi

| Nhóm phản hồi | Kết quả v1.1 |
|---|---|
| Chọn nhiều | Chọn nhiều nguyên liệu và khẩu vị, giữ lựa chọn qua tìm kiếm; nhiều mục mua sắm/kế hoạch, số dòng và quyền được kiểm tra. |
| Công thức lỗi, thiếu CRUD | Tái hiện 3/3 seed 422 do UUID không hợp lệ. Thay ID lỗi, giữ lịch sử, cho tạo/sửa/ẩn, nhập văn bản/URL JSON-LD công khai/OCR ảnh. Nháp không tự ghi kho. |
| Nhập thực phẩm | Nhập nhanh là mặc định, tìm/tạo tên, đơn vị tương thích, nhiều dòng, tùy chọn hạn và dự kiến. Ba phương thức scanner chưa đạt thực tế rút khỏi UI; bốn ca cũ RETIRED, không tính PASS. |
| Ảnh thực phẩm | Ảnh nén PNG tối đa 256 KiB, kiểm tra dữ liệu ảnh, lưu scoped SQL, tải/thay/xóa và ảnh minh họa nhóm. |
| AI hội thoại | Gemini free-form dạng developer-test loopback, xác nhận gửi dữ liệu tổng hợp; có dữ liệu hạn thật/tham khảo/ước tính, trả lời tiếp nối, ghi rõ provider và fallback; không tự ghi kho. Gemini thật chưa gọi. |
| Chuỗi nghiệp vụ | Công thức/đơn vị → thực đơn → kiểm tra thiếu → danh sách → xác nhận mua/nấu, FEFO và idempotency. Hộp thoại xác nhận mua bị mất trong refactor được CI phát hiện và khôi phục trước phát hành. |
| Nhóm/chat | Một thao tác chủ kho xác nhận chuyển bếp cá nhân thành nhóm cùng ID; giữ lô và lịch sử, tạo phòng và membership owner, không tạo lại kho cá nhân sau login; thành viên khác giữ kho riêng và lịch sử chat từ joined_at. |
| Admin | Bỏ giao diện/API global admin và thu hồi quyền runtime không cần; chủ nhóm quản lý thành viên, dữ liệu cá nhân vẫn riêng. |
| Bổ sung | URL template/config lỗi bị phát hiện trước startup, thông báo Auth/SSL tiếng Việt, nhãn form hỗ trợ trình đọc màn hình. |

## Kết quả CI trên bản đã phát hành

| Nhóm | PASS / Tổng |
|---|---:|
| Unit (parser, xác thực, Gemini giả lập, API, security/config) | 39/39 |
| SQL cô lập (45 nghiệp vụ + 27 fresh-install mock + 18 phân quyền) | 90/90 |
| HTTP nghiệp vụ | 47/47 |
| Socket.IO | 4/4 |
| HTTP hồi quy bảo mật | 6/6 |
| Nâng cấp 07–10/guarded và bảo toàn dữ liệu | 4/4 |
| HTTP kho/ảnh thực phẩm | 5/5 |
| HTTP tích hợp v1.1 | 13/13 |
| PostgreSQL native TLS, persistence, worker | 8/8 |
| PostgreSQL hai kết nối đồng thời | 3/3 |
| Chromium hồi quy | 17/17 |
| Chromium v1.1 mới | 8/8 |
| **Tổng lượt ca/nhóm thực thi** | **244/244** |

Bốn job CI đều SUCCESS, build TypeScript/Vite đạt. 25 nhóm Chromium thật, bao gồm 390px và 1440px; ảnh fixture OCR công thức đọc 200 g và 2 quả; sửa/hủy bản nháp không ghi DB. Chuỗi chuẩn 350 → 130 → 250 g, checklist chỉ ghi khi xác nhận. Các ca scanner cũ UI-04, UI-05, UI-06, UI-15 được **RETIRED** theo yêu cầu người dùng và không nằm trong tổng 244. Các nhóm có thể kiểm tra cùng nghiệp vụ ở nhiều lớp, không diễn giải là 244 tính năng độc lập. [Bằng chứng CI](evidence/v11_ci_results.md).

## Nâng cấp Supabase thật

Áp dụng đúng file `database/upgrade_v11_guarded.sql` từ SHA đã kiểm thử, một transaction có kiểm tra fingerprint các bảng dữ liệu người dùng và danh mục riêng; nếu khác rollback. Trước đó đã tập diễn với dữ liệu tổng hợp và seed lỗi v1.0. Kết quả trực tiếp SQL Editor: version=11, 46 bảng RLS, 3 seed hợp lệ, 0 seed ID lỗi còn active, protected_rows_preserved=true. Kiểm tra độc lập sau commit: 46 bảng, 353 cột, 101 FK, 46/46 RLS; backend marker hợp lệ, login hạn chế kế thừa backend, admin revoked, raw chat denied. Không tạo tài khoản hoặc sửa dữ liệu Auth; không tự chuyển hay gộp kho đã tồn tại. Không mở Data API; không nâng gói. Không công bố dữ liệu cá nhân hay credential.

Đây là nâng cấp và kiểm tra SQL thật, **không** phải kiểm thử toàn bộ API v1.1 với tài khoản Auth thật từ Windows. Chủ dự án chạy lại ứng dụng với .env riêng và kiểm tra /api/health. Không cần chạy migration lần nữa trên project đã nâng cấp.

## Giới hạn còn phải nghiệm thu

- Supabase hosted SMTP đăng ký/xác minh/reset thực tế; trước đây người dùng gặp giới hạn gửi email và callback loopback khác thiết bị. Có thể dùng riêng tài khoản thử auto-confirm để kiểm tra nghiệp vụ, không coi đó là test email đạt.
- Gemini key thực, quota và điều khoản: developer test người lớn, dữ liệu tổng hợp không riêng tư, loopback; không coi mock là kết quả provider. URL công thức website thật tùy nguồn có JSON-LD/được phép.
- PWA iOS/Android thật, push remote, tệp chat Storage Cloud, camera/ảnh OCR thực tế nhiều mẫu, multi-device/reconnect và lưu dữ liệu v1.1 trên Cloud qua tài khoản thật. Các tính năng này chưa đủ điều kiện chứng minh end-to-end; xem [ma trận nghiệm thu](V11_ACCEPTANCE.md).
- Production dependency audit 0 known vulnerability ở thời điểm kiểm tra, không thay thế audit bảo mật chính thức. Build cảnh báo chunk lớn nhưng không thất bại. Repository public không đồng nghĩa website production đã triển khai.

Hướng dẫn cập nhật máy Windows: [WINDOWS_SETUP_V11.md](WINDOWS_SETUP_V11.md). Giữ .env/CA riêng, thay mã nguồn sạch, npm ci/build/check:config/start. Nếu mật khẩu SQL từng bị chia sẻ, đổi riêng role hạn chế và restart server.
