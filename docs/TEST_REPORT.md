# BẾP NHÀ — BÁO CÁO KIỂM THỬ SẢN PHẨM

**Phiên bản:** v1.0.0 (triển khai theo thiết kế v0.4–v0.5 và UML chốt)  
**Phạm vi:** FR01–FR08, UI responsive/PWA, API REST, Socket.IO, PostgreSQL, bảo mật  
**Ngày kiểm thử:** 28/12/2026 (giờ Việt Nam)  
**Mã nguồn:** [GitHub – BepNha](https://github.com/NTanTai004/BepNha)  

> Báo cáo này phân biệt rõ kiểm thử đã thực thi và kết quả dự kiến. Dữ liệu thử nghiệm là dữ liệu tổng hợp; không dùng tài khoản, tin nhắn hoặc kho thật của người dùng. Không chứa thông tin xác thực hoặc chuỗi kết nối bí mật.

## 1. Phương pháp và môi trường

- Kiểm thử theo yêu cầu nghiệp vụ, kiểm thử hộp đen qua HTTP, kiểm thử hồi quy, kiểm thử quyền truy cập, kiểm thử tích hợp WebSocket, kiểm thử đầu cuối giao diện, kiểm thử kết nối cơ sở dữ liệu.
- Môi trường cục bộ: Node.js 24.24.0, Express 5, PostgreSQL 17.5 chạy qua PGlite/WASM. Mỗi bộ kiểm thử tạo cơ sở dữ liệu mới và bỏ khi kết thúc; không chỉnh sửa dữ liệu Supabase Cloud.
- CSDL kiểm thử sử dụng chính script migration 01–04 và lớp phân quyền 03; fixture mô phỏng Auth xác minh email, không phải Supabase Auth thật. Express trả kết quả từ truy vấn PostgreSQL, không phải đối tượng JSON giả lập.
- Cơ sở dữ liệu Supabase Cloud là môi trường độc lập, được kiểm tra riêng. Không suy diễn kết quả cục bộ thành kết quả chạy Cloud.
- Trạng thái: **PASS** đã thực thi, đạt kỳ vọng; **FAIL** đã thực thi, không đạt; **BLOCKED** bị chặn do điều kiện môi trường/quyền/cấu hình; **NOT RUN** chưa thực thi hoặc chưa triển khai đầy đủ.

## 2. Tóm tắt kết quả thực thi

| Bộ kiểm thử | Số ca/nhóm | PASS | FAIL | Môi trường |
|---|---:|---:|---:|---|
| SQL nghiệp vụ và an ninh (45 + 27 + 18) | 90 | 90 | 0 | PostgreSQL 17.5/PGlite |
| API HTTP độc lập | 46 | 46 | 0 | Express + PGlite, fixture Auth |
| Socket.IO độc lập | 4 | 4 | 0 | WebSocket thật + Express + PGlite |
| Đồng thời PostgreSQL native 3 kết nối | 3 | 3 | 0 | PostgreSQL native 17.12 riêng |
| Driver PostgreSQL native/TLS + API/worker | 7 | 7 | 0 | PostgreSQL native 17.12, Auth endpoint thử |
| Parser bản nháp hóa đơn OCR | 3 | 3 | 0 | Unit test từ chữ OCR thực tế và dữ liệu tổng hợp |
| Provider mã vạch | 3 | 3 | 0 | Unit test với HTTP response kiểm soát, kiểm tra checksum và fallback |
| OCR nhãn hạn thật HSD/EXP | 2 | 2 | 0 | Unit test, ngày đầy đủ/không suy diễn mơ hồ |
| Thuật toán đề xuất/budget | 3 | 3 | 0 | Unit test chi phí theo FEFO, thiếu giá, loại hết hạn |
| Ý định câu hỏi chatbot | 2 | 2 | 0 | Unit test số phần/thời gian rõ và không tự đoán |
| Công thức AI nháp tùy chọn | 3 | 3 | 0 | Unit test provider mô phỏng, consent và validation |
| E2E Chromium thực, desktop & mobile viewport | 17 | 17 | 0 | Production build + Express + PGlite, fixture Auth |
| **Cộng các kiểm thử cục bộ trong bảng** | **183** | **183** | **0** | Không đại diện chứng nhận sản phẩm hoàn chỉnh |

Kiểm tra riêng môi trường Supabase Cloud (không cộng vào bảng cục bộ): **27/27** truy vấn schema/quyền, **16/16** assertions giao dịch rollback; **24/24** kiểm tra metadata quyền runtime; **4/4** kiểm tra cấu hình/kênh Auth HTTPS đã thực thi. Kết nối PostgreSQL từ máy cloud ban đầu bị lỗi DNS EAI_AGAIN; **đã xác minh kết nối trực tiếp qua GitHub Actions lúc 09:43 ICT (10 PASS/0 FAIL/3 SKIP và API Express non-demo PASS)**; xem mục 8. 4 kiểm tra Auth HTTPS lặp lại không cộng vào tổng.

Số ca SQL gồm 45 kiểm thử nghiệp vụ, 27 kiểm tra schema/RLS trên môi trường mô phỏng Supabase Auth và 18 kiểm tra vai trò thực thi. Số tổng là số ca/nhóm tại các lớp kiểm thử, không phải 100% bao phủ yêu cầu hoặc số lỗi duy nhất. PostgreSQL native nhiều kết nối có bằng chứng riêng; xác thực thật với email, gửi web push thật và Gemini thật chưa nghiệm thu.

## 3. Danh sách kiểm thử API độc lập

Mỗi nhóm là một kịch bản có nhiều điều kiện assert; chỉ PASS nếu tất cả điều kiện của nhóm đều đạt. Kết quả máy đọc được tại [qa_http_results.json](evidence/qa_http_results.json).

| Mã | Thao tác thực tế | Kết quả quan sát | Trạng thái |
|---|---|---|---|
| SEC-01A | GET /me thiếu token, token giả, token chưa xác minh | Cả 3 bị 401 | PASS |
| FR01-01A | 4 danh tính thử, lặp /me và /spaces | Tạo đúng 1 kho cá nhân; danh tính khác nhau | PASS |
| FR01-02A | Tạo hộ, mời member & viewer | Ba vai trò đúng; outsider bị từ chối | PASS |
| FR01-03A | Cập nhật mục tiêu, widget và thứ tự | Lưu và đọc lại; không thay đổi tài khoản khác | PASS |
| CAT-01 | Tra cứu từ danh mục SQL | 18 thực phẩm mẫu, có đơn vị và vị trí | PASS |
| SEC-02A | UUID sai, tài nguyên không được phép, viewer ghi thực phẩm | 422/403; không lộ câu SQL thô | PASS |
| FR02-01 | Tạo bản nháp hai dòng, sửa 151g thành 150g, xác nhận revision | Trước xác nhận tồn 0; cũ bị chặn; tổng 350g | PASS |
| FR02-05A | Lặp nháp/xác nhận, đổi payload cùng khóa, hủy nháp | Không tăng tồn hai lần; payload khác bị 409 | PASS |
| FR02-03A | Tra mã chưa có dữ liệu, mã không hợp lệ | Không tự tạo hạn; mã sai bị 422 | PASS |
| FR03-01A | Trộn sai đơn vị khối lượng và đếm | Cả giao dịch rollback; không tăng kho | PASS |
| FR03-02A | Trứng ước tính, trứng quá hạn thật, cà chua mốc tham khảo | Phân loại và trường ngày riêng | PASS |
| FR04-01A | Tạo công thức chuẩn, lọc kho đủ, tăng số phần | Cơm đủ chắc, trứng cần kiểm tra, tăng phần → thiếu | PASS |
| FR04-02A | Thành viên tránh trứng; yêu cầu nấu cùng thành viên | Loại món chứa nguyên liệu tránh; sở thích riêng | PASS |
| FR04-03A | Tạo hội thoại AI riêng và hỏi kho | Thuật toán trả món cùng phân loại lọc; không sửa kho; người khác bị từ chối | PASS |
| FR05-01 | 2 bữa cần 250g, kho 350g | Tổng nhu cầu 500g, thiếu 150g, chưa xuất kho | PASS |
| FR05-02 | Xác nhận nấu 220g, lặp request | Lấy 200g lô sớm và 20g lô sau; còn 130g, thiếu 120g | PASS |
| FR05-03A | Sinh danh sách mua theo thiếu, sinh lại, tick | 1 mục 120g, không trùng; tồn vẫn 130g | PASS |
| FR05-03B | Xác nhận mua 120g, retry, đổi lượng giữ request key, gửi lại mục đã mua | Tồn 250g; không cộng lần 2; yêu cầu xung đột bị 409 | PASS |
| FR05-04 | Xác nhận dùng 251g, sau đó hai HTTP request dùng 250g | Thiếu bị 409, rollback; 2 request trả cùng operation; tồn 0 | PASS |
| FR03-03 | Điều chỉnh âm quá lượng, dùng lô quá hạn, bỏ đi, retry | Không âm; cấm dùng quá hạn; loại 1 lần, còn 14 quả | PASS |
| FR07-01 | Thống kê theo đơn vị/giá; owner & member | Tách g/quả; tiền biết và số giao dịch không biết giá; dữ liệu chung khớp | PASS |
| FR07-02A | Tài khoản thường gọi truy vấn/thêm danh mục admin | 403 | PASS |
| FR06-01A | Lưu cài đặt thông báo; đặt ngưỡng gạo 10g khi tồn 0 | Tùy chọn đúng; phát hiện dưới ngưỡng | PASS |
| FR08-01A | Gửi chữ, retry, lấy lịch sử; viewer và outsider | Tin duy nhất; viewer không gửi; outsider không xem | PASS |
| FR08-02A | Ghim tin cũ, mời người mới, reply tin cũ | Không xem tin/ghim cũ; reply trái quyền bị từ chối, tham chiếu reply cũ được ẩn | PASS |
| FR08-03A | Reaction, reply, share công thức, pin, read, limit=1 | Cùng hiển thị cho thành viên có quyền; unread về 0; phân trang hoạt động | PASS |
| FR08-02B | Thu hồi quyền, rejoin, nhận tin mới, đổi viewer | Thu hồi mất quyền; tái tham gia không đọc lịch sử cũ; viewer không gửi | PASS |
| FR06-02A | Đọc in-app; đăng ký push khi chưa cấu hình | Đọc được; push trả trạng thái không khả dụng 503 | PASS (fallback) |
| SEC-01B | Đưa test Auth vào live DB, chèn owner_id/actor_id trong request | Khởi tạo bị chặn; actor lấy từ phiên xác thực | PASS |
| SEC-01C | Token mời sai email, phát lại token, viewer mời | Các thao tác sai đều 403 | PASS |
| FR08-03B | Upload PNG, retry, tải bytes, giả MIME, thu hồi/rejoin | Bytes khớp, private/no-store; sai MIME 422; người mất quyền không tải ảnh cũ | PASS (storage cục bộ) |
| SEC-01D | Ghi sở thích thực phẩm tùy chỉnh, thu hồi quyền | Ẩn tên thực phẩm thuộc hộ đã rời; không lộ sang kho khác | PASS |
| FR06-01B | Worker chạy hai lần, nhắc tồn/hạn, tắt cảnh báo cho viewer | Thông báo tạo từ SQL; không trùng; viewer không nhận loại đã tắt; đánh dấu đọc | PASS |
| FR04-03B | Lặp request AI cùng khóa và đổi nội dung giữ khóa | Hai phản hồi giống nhau; nội dung khác 409; lịch sử vẫn 2 tin | PASS |
| FR05-04B | Xác nhận lại bữa đã nấu với lượng thực tế khác | 409; kho vẫn 0 | PASS |
| FR06-02B | Đăng ký endpoint tổng hợp, đổi/cập nhật ID, thao tác chéo user và host độc hại | Chỉ chủ sở hữu cập nhật; endpoint sai 422; opt-out tắt record; chưa gửi push thật | PASS (record local) |
| FR08-04 | Tắt tiếng chat, enqueue 2 lần, bật lại, thu hồi và tái gia nhập | Một cảnh báo, mute không pending push; bật lại báo pending, người rời không đọc tin cũ | PASS |
| FR03-04 | Đọc ledger qua API, đối chiếu delta và người thực hiện, truy cập kho khác | Tổng biến động gạo 0 sau xuất hết; có dấu +/-; không số dư âm; chéo kho 403 | PASS |
| FR01-04 | Thêm người dùng bữa hợp lệ, trùng và bị thu hồi quyền | Hai người ghi đúng; trường hợp trùng/revoked 422; không sinh bữa dở | PASS |
| FR07-01B | Nhóm thống kê theo danh mục + đơn vị + thao tác | Ngũ cốc g và trứng quả tách riêng | PASS |
| FR07-02B | Admin CRUD danh mục/thực phẩm, công thức, mốc tham khảo; audit; thử đọc hộ | Tạo/sửa/ẩn/kích hoạt lại đúng; audit lưu; không quyền mặc định đọc hộ/nhóm | PASS |
| SEC-05 | Admin thử đưa thực phẩm riêng vào công thức public và sửa công thức riêng; user thường gọi admin | 422 và rollback; truy cập riêng 404; user thường 403 | PASS |
| FR04-04A | Optional AI draft: không consent/không key/viewer/outsider | 422/503/403; không gọi provider | PASS |
| FR04-04B | API nháp dùng provider mô phỏng hợp lệ/sai JSON; xác nhận lưu | Context không chứa UUID hộ/user/food; không ghi trước xác nhận; lưu source ai; sai JSON 503 | PASS (provider mô phỏng) |
| FR04-05 | Tính chi phí thực phẩm dựa hai lô biết giá, so sánh budget; dữ liệu giá thiếu | Giá vốn 1000/4000 VND, xếp món rẻ hơn, giá thiếu null | PASS |
| FR08-05 | Mở nội dung chia sẻ từ tin có quyền, thu hồi, tái gia nhập | Chặn mở trước khi rejoin; joined_at mới; không còn quyền tin/chia sẻ cũ | PASS |

## 4. Kiểm thử WebSocket

Chạy một tiến trình server thực có địa chỉ loopback riêng; Socket.IO sử dụng WebSocket, không gọi hàm nội bộ giả lập. [Kết quả JSON](evidence/qa_realtime_results.json).

| Mã | Kịch bản | Quan sát | Trạng thái |
|---|---|---|---|
| RT-01 | Token sai; outsider subscribe | Handshake sai bị từ chối; outsider không được subscribe | PASS |
| RT-02 | Chủ hộ gửi tin, thành viên và outsider đồng thời kết nối | Thành viên hợp lệ nhận refresh; outsider không nhận; SQL có tin sau commit | PASS |
| RT-03 | Thu hồi quyền rồi người khác gửi tin mới | Người bị thu hồi nhận thông báo mất quyền, không refresh tin; HTTP 403 | PASS |
| RT-04 | Ngắt kết nối, vào lại hộ, gửi lại cùng request ID | Lịch sử chỉ từ lần gia nhập mới; tin lặp không nhân đôi | PASS |

## 5. Kiểm thử nghiệp vụ trọng yếu FEFO

| Bước | Dự kiến | Thực tế SQL/API |
|---|---|---|
| 1 – Nhập gạo 0,2kg và 150g | 200 + 150 = 350g | 350g |
| 2 – Lập 2 bữa, cần 250g/bữa | 500g, thiếu 150g, kho không đổi | 350g / thiếu 150g |
| 3 – Nấu thực tế 220g | Lô sớm 200g, lô sau 20g; còn 130g | 130g, thiếu 120g |
| 4 – Tick mua 120g | Kho không đổi | 130g |
| 5 – Xác nhận mua | Tăng 120g một lần | 250g |
| 6 – Thử xuất 251g | Từ chối, không trừ dở | 409, còn 250g |
| 7 – Hai request xác nhận 250g | Một operation duy nhất; không âm | 0g, cùng operation ID |

Kịch bản đạt ở lớp SQL và lớp HTTP. Hai HTTP request được gửi song song trên server cục bộ nhưng PGlite sử dụng một hàng đợi giao dịch; đây **không** phải test native PostgreSQL nhiều kết nối độc lập. Kiểm thử native riêng đã thực thi tiếp theo (mục 7), xác nhận được khóa và tranh chấp nhiều kết nối.

## 6. Hồi quy và lỗi phát hiện

| Mã lỗi | Triệu chứng | Xử lý | Kết quả kiểm tra lại |
|---|---|---|---|
| BUG-01 | Lặp khóa xác nhận mua nhưng thay lượng, API trả 200 thay vì 409 | So đối chiếu fingerprint payload, người tạo, loại nhập và list; chặn reuse sai | Lần đầu 27/28 pass; sau sửa 28/28 pass; bộ mở rộng 46/46 pass |
| BUG-02 | Kiểm tra mã nguồn AI có phép parse UUID trung gian không dùng, có thể từ chối yêu cầu hợp lệ | Bỏ parse thừa, dùng UUID ổn định | Hội thoại AI riêng và truy vấn đề xuất thực tế PASS |
| BUG-03 | Kiểm tra mã nguồn thấy lưu ảnh trước kiểm tra role | Kiểm tra quyền write trước storage.store; kiểm tra lại trong transaction gửi tin | Viewer bị chặn, upload/download thật cục bộ PASS |
| BUG-05 | Native pg.Pool kết thúc trong lần mở rộng test phát ra lỗi idle không được xử lý, exit 1 | Gắn listener lỗi an toàn, đóng pool nếu startup thất bại | Native TLS/worker 7/7, exit 0 sau thử lại |
| BUG-06 | Browser tải weights COCO-SSD từ CDN gặp ERR_EMPTY_RESPONSE | Chuẩn bị weights chính thức với hash ở build, phục vụ cùng origin, giữ fallback | Browser thực nhận diện ảnh cà rốt và không tự ghi tồn kho |
| BUG-04 | Kiểm tra mã nguồn thấy sở thích món tùy chỉnh có thể hiện tên của hộ sau khi rời | Chỉ trả món global hoặc scope còn tư cách thành viên active | Ca thu hồi quyền mở rộng PASS |

## 7. Kiểm thử PostgreSQL native độc lập

**Không phải Supabase Cloud.** Dùng PostgreSQL 17.12 standalone disposable trên loopback; dừng và xóa cơ sở dữ liệu thử sau khi chạy. Kết quả [native_concurrency.txt](evidence/native_concurrency.txt) và [native_tls_runtime.txt](evidence/native_tls_runtime.txt).

| Mã | Ca thực thi | Quan sát | Trạng thái |
|---|---|---|---|
| NATIVE-CONC-01 | Hai giao dịch ghi + 1 kết nối quan sát | Giao dịch thứ hai chờ khoá giao dịch thứ nhất | PASS |
| NATIVE-CONC-02 | Commit giao dịch đầu tiên, giao dịch sau không đủ tồn | Giao dịch sau thất bại thay vì xuất vượt lượng | PASS |
| NATIVE-CONC-03 | Đọc kho, trạng thái bữa, retry | 130g, 1 bữa đã nấu, retry không trừ tiếp | PASS |
| NATIVE-DRV-01 | pg.Pool chạy đường TLS thực và role hạn chế | Kết nối native, TLS, role đúng, không quyền ghi thô tồn kho/đọc chat thô | PASS |
| NATIVE-DRV-02 | Middleware Auth HTTP thực, endpoint Auth **mô phỏng** | Token sai bị 401 | PASS |
| NATIVE-DRV-03 | Hồ sơ liên kết Auth FK, kho cá nhân, outsider | Kho tự tạo và quyền chéo hộ bị từ chối | PASS |
| NATIVE-DRV-04 | HTTP intake draft/confirm qua pg driver | Thêm đúng 42g vào native PostgreSQL | PASS |
| NATIVE-DRV-05 | Đóng/mở pool lần nữa, retry | Dữ liệu 42g vẫn còn; không thêm hai lần | PASS |
| NATIVE-DRV-06 | Worker mở kết nối native TLS bằng role riêng | Role worker đúng, TLS xác minh, không quyền backend vượt scope | PASS |
| NATIVE-DRV-07 | Worker tạo cảnh báo native, lặp cùng scan | Cảnh báo thật trong SQL, không trùng | PASS |

Lần mở rộng đầu tiên 7 assertions đạt nhưng tiến trình thoát lỗi pool idle 57P01 khi teardown. Đã sửa listener lỗi đã lọc thông tin và cleanup khởi tạo; chạy lại đủ 7/7 và exit 0. Đây là hồi quy được phát hiện/thử lại, không che lỗi lần đầu.

## 8. Kiểm tra Supabase Cloud thật và giới hạn kết nối

- Schema cloud PostgreSQL thực có 46 bảng, 351 cột, 101 FK và 46 bảng bật RLS. [cloud_smoke_05.csv](evidence/cloud_smoke_05.csv) có 27/27 PASS; SQL Editor chỉ truy vấn SELECT và kiểm tra grants. 9 nhóm thực phẩm, 7 đơn vị, 18 thực phẩm và 3 công thức mẫu. Không có tài khoản, hộ hoặc tồn riêng tư.
- Sau kiểm tra 05, migration 06 thêm 2 hướng dẫn bảo quản có nguồn foodsafety.gov; [cloud_storage_06.csv](evidence/cloud_storage_06.csv) ghi chính xác 2 dòng (thịt gà, thịt heo) và 0 user/space/lot. Đây là mốc tham khảo, không phải hạn thật. Không coi dữ liệu tham khảo là bảo đảm an toàn.
- [cloud_transaction_93.csv](evidence/cloud_transaction_93.csv): 16/16 assertions giao dịch tổng hợp trên PostgreSQL cloud trong rollback, xác nhận fixture Auth/app/hộ đều còn 0 dòng sau rollback. Đây là SQL test qua Dashboard, không phải API web kết nối Cloud.
- [cloud_role_checks.csv](evidence/cloud_role_checks.csv): 24/24 kiểm tra metadata riêng cho hai role application và worker (12 mỗi role), quyền hạn, giới hạn kết nối, không admin/RLS bypass, không đọc Auth/chat thô, không ghi stock thô. Không đánh đồng metadata quyền với đăng nhập đã xác thực.
- [cloud_auth_https.log](evidence/cloud_auth_https.log): 4 kiểm tra kết nối Auth HTTPS và cấu hình PASS; email verification bật, yêu cầu không có bearer bị từ chối. Gửi email xác minh/quên mật khẩu thật chưa chạy (cần hộp thư test và SMTP).
- [cloud_runtime_login.log](evidence/cloud_runtime_login.log): cấu hình DB PASS, nhưng kết nối PostgreSQL từ tiến trình Node.js chặn ở mạng/DNS (EAI_AGAIN). Đây là **BLOCKED ở môi trường ban đầu**, được giải quyết sau đó trên runner GitHub Actions. Mã kết nối/driver cũng đã được kiểm tra riêng trên PostgreSQL native có TLS, role hạn chế.
- [Cloud CI run 3](https://github.com/NTanTai004/BepNha/actions/runs/52211490884): PASS 10, FAIL 0, SKIP 3 (xác minh CA/TLS, login SQL hạn chế, schema/RLS/dữ liệu tham chiếu, từ chối đọc chat thô và ghi kho trực tiếp; 4 Auth HTTPS lặp lại). Express chạy non-demo trên loopback và `/api/health` PASS với `status=ok, database=supabase`, truy vấn SELECT 1 bằng app pool thật. Run 1 lỗi CA; run 2 đã kết nối nhưng kiểm tra quyền bằng tên auth.users bị 42501, sửa sang OID mà không mở quyền. Login & secret tạm đã xóa, hai login chính vẫn còn. [Bằng chứng và phạm vi](evidence/cloud_ci_runtime.md).

## 9. Hướng chạy lại

Từ thư mục mã nguồn:
```sh
npm ci
npm run test:db
node tests/qa-http.mjs
node tests/qa-realtime.mjs
npm test
npm run build
node tests/qa-browser.mjs
BEPNHA_LOCAL_DEMO=1 npm start
```

- Cơ sở dữ liệu test sử dụng PGlite, xóa fixture sau khi hoàn thành. Không chạy 90_demo_seed.sql hoặc 91_test.sql trên dữ liệu thật.
- Các log SQL độc lập: [qa_local_sql.log](evidence/qa_local_sql.log). Các JSON chỉ chứa tên ca và kết quả, không chứa token.
- npm ci độc lập trong thư mục sạch với package/lock: 276 packages cài thành công, exit 0. Sau đó kiểm tra lại chính snapshot mã nguồn allowlisted cuối cùng trong môi trường sạch: npm ci, build production từ đầu gồm OCR worker/lang và weights COCO-SSD chuẩn bị lại, Vite build 20,03 giây; chạy lại unit 16/16, SQL 90/90, HTTP 46/46 và Socket.IO 4/4. Mã app/SQL/package trùng bản chốt. Đây là xác nhận tái lập, không cộng lần chạy lặp vào tổng số ca. [qa_build_install.txt](evidence/qa_build_install.txt). Bằng chứng kiểm tra snapshot: [clean_release_verification.txt](evidence/clean_release_verification.txt).
- npm audit --omit=dev kiểm tra dependency sản xuất tại thời điểm chạy: 0 lỗ hổng được báo (không phải kiểm toán an ninh toàn diện).
- Không sử dụng thông tin cá nhân thật, không tắt RLS/xác minh email, không chạy tính năng demo với live DB.

## 10. Kiểm thử nhận diện, mã vạch, nhãn

- **Tesseract.js OCR tiếng Việt/Anh:** WASM local chạy thật trên hóa đơn tổng hợp 800×470. Điểm confidence nội bộ 83 trên ảnh này (không phải tỷ lệ đúng), đọc được ba tên dòng và 0,2kg, 250g, 4 quả nhưng lỗi khoảng trắng/dấu và đọc “quad”. Parser chỉ tạo gợi ý 2 lượng/đơn vị rõ ràng và giá cuối dòng; giữ lượng trứng chưa chắc để người dùng tự xác nhận. [qa_ocr_engine.txt](evidence/qa_ocr_engine.txt). Worker/core và dữ liệu ngôn ngữ miễn phí được chuẩn bị từ npm lock, cùng origin; không gửi hóa đơn lên dịch vụ OCR ngoài.
- **Mã vạch:** kiểm tra checksum GTIN và fallback 3/3 unit. Tra mã sản phẩm chỉ đề xuất thông tin danh mục; barcode không cung cấp hạn thật của lô. Tích hợp nguồn tra mã công khai có khả năng bị chặn hoặc không có sản phẩm; luôn nhập tay được.
- **Hạn trên nhãn:** parser 2/2 unit; chỉ chấp nhận ngày rõ ràng, đầy đủ đứng cạnh HSD/EXP; không suy từ NSX, best-before, tháng/năm hoặc ngày không hợp lệ/mâu thuẫn. Người dùng phải chọn áp dụng vào bản nháp.
- **Nhận diện ảnh:** COCO-SSD lite_mobilenet_v2 với weights chính thức, chạy local; thử ảnh cà rốt mẫu đã nhận diện đúng nhãn; lần đầu browser tải CDN bị ERR_EMPTY_RESPONSE, chuyển sang chuẩn bị weights cùng origin khi build, không thay đổi model/giả lập đầu ra. Nhận diện chỉ giới hạn các lớp thực phẩm hỗ trợ. Không đánh giá tỷ lệ nhận diện tổng quát từ một ảnh. Không suy ra lượng, hạn dùng, an toàn từ ảnh.

## 11. Kiểm thử giao diện và PWA

Chạy Playwright trên Chromium 158 headless, production build Vite và Express thật phục vụ các file frontend, dữ liệu lưu vào PostgreSQL cục bộ qua API. Dùng ảnh tổng hợp và kho mới; không dùng tài khoản hoặc cơ sở dữ liệu Cloud. Kiểm tra desktop 1440 × 900 và viewport mobile 390 × 844; đây không phải kiểm tra trên iPhone/Android vật lý. Ảnh minh chứng được chụp từ ứng dụng chạy thật, không phải mockup.

| Mã | Thao tác giao diện thực thi | Kết quả quan sát | Trạng thái |
|---|---|---|---|
| UI-01 | Đăng nhập demo, dashboard desktop 1440 × 900 | Bố cục đúng, không tràn ngang, banner môi trường thử | PASS |
| UI-02 | Mở 4 cách nhập, thêm 2 dòng, lưu bản nháp rồi xác nhận | Trước xác nhận 0g; sau xác nhận 2 lô 200g + 150g = 350g; UI hiện đúng dữ liệu SQL | PASS |
| UI-03 | Tìm kiếm thực phẩm không có, đổi từ khóa | Trạng thái rỗng và lọc khôi phục đúng | PASS |
| UI-04 | Tải ảnh barcode EAN-13 tổng hợp | ZXing đọc số 3017620422003; không tự điền ngày, không nhập kho | PASS |
| UI-05 | Tải ảnh hóa đơn tổng hợp, OCR và đọc dòng nháp | Hai lượng rõ 0,2kg và 250g được gợi ý; ngày trống; kho không đổi | PASS |
| UI-06 | Tải ảnh cà rốt và chạy COCO-SSD trong browser | Gợi ý “Cà rốt · 99%” (confidence mẫu, không phải accuracy); lượng/hạn trống, không nhập kho | PASS |
| UI-07 | Tạo công thức riêng, lên bữa, chuyển tuần/ngày, sửa lượng đã nấu | Lên bữa không đổi 350g; dùng thực tế 220g → 130g, SQL xác nhận | PASS |
| UI-08 | Tạo hộ bằng màn hình cài đặt; gửi tin nhóm qua UI | Hộ mới xuất hiện, nội dung tin trong PostgreSQL thử, hiển thị trên chat | PASS |
| UI-09 | Mở mua sắm, thống kê, AI assistant; gửi câu hỏi | Các màn hình tải đúng; trả lời từ thuật toán kho; không lỗi runtime | PASS |
| UI-10 | Viewport 390 × 844 và điều hướng dưới, nút + | Sidebar ẩn, menu mobile và modal 4 cách nhập đúng; không tràn ngang | PASS |
| UI-11 | Manifest, service worker, kiểm cache, giả lập offline | SW đăng ký; cache có trang dự phòng, không chứa API/socket; mất mạng có trang offline | PASS |
| UI-12 | Thu thập pageerror suốt các thao tác | 0 ngoại lệ JavaScript không xử lý | PASS |
| UI-13 | Tạo checklist gạo 120g, tick rồi xác nhận hàng mua | Tick kho vẫn 130g; xác nhận thực nhận → 250g; nhóm ngũ cốc đúng | PASS |
| UI-14 | Đổi thứ tự, ẩn widget và lưu, trở về dashboard, khôi phục | Cấu hình lưu SQL, dashboard theo thứ tự/ẩn hiện đã lưu; khôi phục mặc định | PASS |
| UI-15 | OCR nhãn tổng hợp có NSX và HSD 31/01/2027 | HSD trống trước ứng dụng; nhấn xác nhận áp dụng 2027-01-31; kho không đổi | PASS |
| UI-16 | Mở lịch sử nhập/xuất sau nấu và mua | Biến động +/- và người thực hiện lấy từ ledger SQL | PASS |
| UI-17 | Admin UI với fixture quản trị riêng: tạo/sửa/ẩn nhóm; mở tab công thức và nguồn | Dữ liệu SQL đúng, tab công thức và nguồn mở; không cấp admin cho tài khoản demo thông thường | PASS |

Kết quả thực thi cuối: **17/17 PASS**, exit 0, [qa_browser_results.json](evidence/qa_browser_results.json). Không có ca SKIP trong bộ browser cuối. Các kiểm thử tích hợp dịch vụ ngoài/thiết bị vật lý vẫn được ghi riêng ở phần giới hạn.

Lần kiểm thử đầu ghi nhận lỗi tải model mạng CDN trong browser sandbox; đã chuẩn bị weights từ nguồn chính thức khi build để inference cùng origin, không giả lập kết quả. Các lần chạy đầu cũng phát hiện một số locator test chưa đợi React cập nhật hoặc chọn nhầm tên control; đã điều chỉnh harness để quan sát trạng thái UI/SQL sau khi thao tác, không coi lỗi locator là lỗi ứng dụng. Các ca được đánh giá lại trên bản build cuối.

## 12. Đối chiếu phạm vi chức năng

| Phạm vi | Đã kiểm chứng | Điều kiện còn mở |
|---|---|---|
| FR01: tài khoản, kho cá nhân/hộ, quyền, sở thích, thành viên ăn | Auth adapter thử, profile tự tạo kho, membership/role/invite, chọn người ăn, tùy chọn widget và cách ly tài khoản | Supabase Auth gửi email, xác minh, reset bằng hộp thư thật; chưa kiểm tra vòng đời tài khoản thật trên Cloud |
| FR02: 4 cách nhập, nháp và xác nhận | Thủ công, OCR hóa đơn/nhãn, ZXing mã vạch, COCO-SSD ảnh mẫu, sửa/duyệt, duplicate; dữ liệu nhạy cảm OCR/camera xử lý tại trình duyệt | Không bao phủ mọi hóa đơn, loại thực phẩm, mã sản phẩm hoặc camera vật lý; phải xác nhận thủ công khi không rõ |
| FR03: kho từng lô, lượng và hạn, FEFO, ledger | Đổi đơn vị, estimated, hạn thực/mốc tham khảo, cảnh báo dưới ngưỡng, xuất/bỏ/điều chỉnh có lịch sử, rollback và native đồng thời | Dữ liệu thật theo thời gian, đánh giá bảo quản từ nguồn chính thức còn hữu hạn; không bảo chứng an toàn thực phẩm |
| FR04: gợi ý cá nhân hóa, chatbot, công thức AI | Thuật toán đọc kho, mục tiêu no-purchase, budget biết giá, sở thích, khẩu phần, private chat, provider mock/validation/consent và lưu nháp | Gemini thật chưa có key được xác thực; khi chưa cấu hình sử dụng gợi ý/giải thích theo thuật toán, không tự nhận là LLM thật |
| FR05: thực đơn, mua sắm, xác nhận nấu | Ngày/tuần, món từ gợi ý, snapshot định lượng, sửa lượng, danh sách nhóm, thêm/check không đổi kho, mua thực nhận, FEFO chống trùng | Kế hoạch trợ lý dựa thuật toán; cần thử thêm thực đơn phức tạp và người dùng nhiều thiết bị thật |
| FR06: cảnh báo và push | Worker tạo cảnh báo thật SQL, dedup, cài đặt loại thông báo, đọc marker, mute và quyền thiết bị/push record | Chưa có bằng chứng gửi web push/VAPID tới thiết bị vật lý; cần HTTPS và cấu hình khóa push trên host |
| FR07: thống kê, admin | Ledger nhóm theo thời gian, loại, đơn vị, giá biết/không biết, admin CRUD danh mục/công thức/mốc tham khảo và audit, không có quyền đọc kho mặc định | Thống kê theo lịch sử sử dụng thật và bộ dữ liệu dài hạn; không suy giá thiếu; chưa benchmark |
| FR08: nhóm chat | API/WebSocket thật, chữ, reply/react/pin/share, ảnh storage cục bộ, unread, mute và thông báo, revoke/rejoin cutoff; frontend chia sẻ kiểm tra quyền | Chưa kiểm tra private bucket Supabase Storage và gửi push thực tế; chưa có thử nghiệm nhiều thiết bị vật lý |
| UX/PWA | Desktop và viewport mobile, 4 cách nhập, widget cá nhân, ngày/tuần, nút AI, offline fallback, cache không chứa API; icon/manifest/SW | Cài đặt thực tế trên iOS/Android, quyền camera/push và màn hình đa kích thước chưa nghiệm thu vật lý |

## 13. Giới hạn và hạng mục bổ sung

- Kiểm thử giao diện, OCR, quét mã/nhãn và nhận diện ảnh trên Chromium đã thành công với fixture tổng hợp. Chưa đo accuracy trên tập ảnh lớn, khả năng camera thật, tốc độ trên điện thoại cấu hình yếu hoặc mức tăng số thao tác so với nhập tay.
- PostgreSQL Cloud: SQL Editor đã thực thi và qua 67 ca kiểm tra riêng (27 schema + 16 transaction + 24 quyền); app qua CI chạy non-demo đã kiểm chứng kết nối trực tiếp. Phân biệt kết quả SQL Editor, smoke driver và API health với luồng kinh doanh Auth thật.
- Chưa nghiệm thu email signup/verification/reset thật với SMTP, Gemini provider tùy chọn có khóa, giao nhận push VAPID thật trên điện thoại, triển khai endpoint sản xuất. Đồng thời native PostgreSQL đã được kiểm thử cục bộ với 3 kết nối riêng.
- Cần bổ sung đánh giá khả năng nhận diện/tập ảnh đa dạng, thời gian xử lý trên thiết bị yếu và trải nghiệm người dùng thật trước khi tuyên bố đạt chất lượng sản phẩm cuối.

**Kết luận:** trên bản build đã chốt, 183 ca/nhóm kiểm thử cục bộ thuộc các lớp SQL/API/native driver/WebSocket/unit/giao diện đều đạt; kết quả cloud SQL riêng 67/67 và Auth HTTPS 4/4 kiểm tra đã chạy. Đây là bản ứng dụng hoạt động với dữ liệu SQL thật cục bộ và đã kiểm tra nghiệp vụ trên Supabase thật qua Dashboard rollback. Đã nghiệm thu smoke kết nối app-to-Supabase Cloud trực tiếp qua GitHub Actions với login giới hạn, TLS và health endpoint; không cộng trùng các ca Auth hay số ca cục bộ. Chưa nghiệm thu end-to-end nghiệp vụ với Auth thật, email, storage, push, Gemini thật hay deployment production. Bước tiếp theo là bộ kiểm thử end-to-end với tài khoản/hộp thư thử riêng, giữ nguyên RLS và không công khai bí mật.
