# Báo cáo kiểm thử Bếp Nhà v1.5

**Ngày nghiệm thu:** 29/12/2026. **Mục tiêu:** xử lý phản hồi thực tế trên Windows, kết hợp toàn bộ yêu cầu vào một bản cập nhật. Kiểm thử bằng dữ liệu giả lập, môi trường cô lập; không đưa dữ liệu người dùng vào model.

## 1. Phạm vi thay đổi

| Mục | Yêu cầu nghiệm thu |
|---|---|
| Chatbot AI | Kho Supabase thật không gửi Gemini miễn phí. Ollama chạy local-only, tự gọi model, nhãn trạng thái đúng, lỗi/quota/model bận fallback thuật toán. Lịch sử riêng theo tài khoản/không gian. |
| Công thức mới từ chatbot | Chỉ câu yêu cầu rõ mới sinh bản nháp cấu trúc. Mã thực phẩm/đơn vị/định lượng phải hợp lệ; điều kiện kiêng và không mua thêm được kiểm tra. Xem/chỉnh sửa rồi lưu, không có công thức hoặc stock write tự động. |
| Nhập công thức | Bỏ dán văn bản và OCR ảnh; giữ nhập URL HTTPS có Recipe JSON-LD, xử lý URL an toàn, sửa nháp và nhập thủ công. API cũ trả HTTP 410. |
| Quản lý không gian | Mỗi tài khoản tối đa một không gian sở hữu hoạt động, vẫn tham gia kho người khác theo mã mời; owner xác nhận xóa logic, thu hồi quyền và lời mời. Không tự xóa/gộp kho trùng cũ. |
| Gợi ý kế hoạch | Chọn tối nay, ngày mai, ngày/bữa cụ thể, tuần hoặc 1–7 ngày. Theo ngày của kho, dự kiến FEFO tuần tự và bữa đang hoạt động; sửa/lưu nháp, không trừ stock. |
| Hồi quy | Đăng nhập demo/Auth fixture, nhập kho, FEFO, mua sắm, thống kê, công thức, quyền, chat realtime, PWA và mobile. |

## 2. Kết quả kiểm thử tự động tại máy thử nghiệm

| Suite | Đạt | Ghi chú |
|---|---:|---|
| Node test | 74/74 | Bao gồm mới quản lý kho, Ollama, nháp công thức, ngày/bữa và migration |
| SQL PGlite | 90/90 | Hàm nghiệp vụ, quyền, RLS, ràng buộc, stock ledger |
| HTTP | 47/47 | Endpoint nghiệp vụ và phân quyền |
| Realtime Socket.IO | 5/5 | Kiểm tra cả archive và từ chối subscribe lại |
| HTTP regression | 6/6 | Xác thực, push registration, xử lý lỗi |
| Upgrade | 5/5 | Dữ liệu cũ v1.0.1→v1.2, RLS |
| Pantry V11 | 5/5 | Nhập nhanh, ảnh riêng và tính idempotent |
| Integration V11 | 13/13 | Link import, CRUD, kế hoạch, household, AI fixture |
| Dietary | 22/22 | Không cá/cay, lượng, điều kiện kiêng, review |
| Chromium legacy | 17/17 | 4 ca quét kho đã ngừng, không tính PASS |
| Chromium V11–V13 | 12/12 | Link recipe, Gemini mock, bộ lọc và workflow |
| Chromium mobile V14 | 19/19 | 320/360/390/414/768/844 CSS px |
| Auth UI V14 | 6/6 | Supabase SDK fixture, không gửi mail thật |
| Chromium AI local V15 | 3/3 | Tự động, tắt/bật, fallback, nháp công thức và lưu |
| Chromium space V15 | 6/6 | Hủy/xóa/khôi phục khả năng tạo, quyền và realtime |
| Chromium plan V15 | 5/5 | Đúng 1–7 ngày/bữa, sửa rồi lưu, không đổi kho |
| PostgreSQL native TLS | 9/9 | PostgreSQL 17.12 thật cô lập; hai connection đồng thời; không kết nối CSDL thật |

**Tổng 344 ca/nhóm chạy trực tiếp tại máy thử nghiệm:** 68 browser, 276 ca/nhóm SQL, API, unit và native. Không cộng các ca scanner đã ngừng hoặc lần chạy lặp. Build TypeScript/Vite thành công; cảnh báo chunk minified >500 kB vẫn còn, không phải build failure.

CI riêng còn có kiểm thử hai giao dịch FEFO đồng thời trên service PostgreSQL 17 (3 nhóm), kiểm tra kết quả tại GitHub Actions cho phiên bản phát hành.

## 3. Kiểm thử model thật (không phải mock)

Ollama 0.40.26 chạy loopback với cloud disabled; model chính thức `qwen3:4b-instruct`, 2,5 GB. Chỉ sử dụng kho giả lập. Model Qwen3 4B thinking ban đầu tạo suy luận dài, nên đã bỏ khỏi cấu hình hỗ trợ và chọn bản instruct không suy luận dài; adapter từ chối JSON sai/câu trả lời bị cắt.

- **LIVE-01:** smoke kết nối model thật, sinh văn bản tiếng Việt về gạo/cà rốt, không truy cập DB. PASS.
- **LIVE-02:** HTTP thực qua app + SQL PGlite giả lập, kho 250 g gạo và 100 g cà rốt; AI trả gợi ý sinh văn bản mang nhãn Ollama, tồn kho không đổi. PASS.
- **LIVE-03:** ca âm tính không mua thêm: model tạo bản nháp có bước nấu dùng nước nhưng kho giả lập chưa khai báo nước, hệ thống **từ chối** bản nháp (fallback thuật toán, không tự lưu). PASS kiểm soát nghiệp vụ; không phải model tạo thành công.
- **LIVE-04:** thêm 500 ml nước vào fixture; yêu cầu tạo công thức cơm cà rốt 1 phần với 100 g gạo, 50 g cà rốt, 200 ml nước. Model thực sinh bản nháp hợp lệ; POST lưu chỉ sau xác nhận, số công thức tăng 1, snapshot kho trước/sau giống nhau. PASS.

Không coi 4 ca này là thước đo độ chính xác tổng quát của mô hình. Kết quả sinh, RAM và tốc độ tùy câu hỏi, phần cứng và model. Gợi ý có thể sai; xem thành phần thực tế, không bảo đảm an toàn thực phẩm/dị ứng.

## 4. Các giới hạn thực tế cần người dùng kiểm tra

- Windows thật của Tài chưa được kết nối trực tiếp vào máy thử nghiệm: cài Ollama, chạy smoke, cấu hình Node/PostgreSQL và bản cập nhật bằng tài khoản thật cần kiểm tra tại máy.
- Các luồng đăng ký/xác minh/khôi phục mail thật, push tới điện thoại thật, Cloud Storage, cài PWA vật lý iOS/Android chưa chứng minh end-to-end. Kiểm thử Auth ở trên dùng endpoint tổng hợp.
- URL import chỉ hỗ trợ trang Recipe JSON-LD công khai; fixture có DNS/TLS mô phỏng, không khẳng định mọi website sẽ nhập được. Nếu một link không hỗ trợ, sửa tay.
- Gợi ý kế hoạch chọn đúng ngày/bữa, không phân loại món chỉ phù hợp sáng/tối nếu trong danh mục chưa có metadata này. Không tự giữ chỗ kho hoặc trừ kho; người dùng kích hoạt và xác nhận nấu.
- Migration 12 yêu cầu schema v12, không xóa bảng/cột/dữ liệu; lưu legacy duplicate để owner tự xử lý; xác minh riêng trên Supabase thật trước khi dùng v1.5 Cloud. Không chạy seed demo thật.

## 5. Nguồn và hướng dẫn

- [GitHub BepNha](https://github.com/NTanTai004/BepNha)
- [Nâng cấp Windows](V15_UPGRADE_WINDOWS.md)
- [Ollama local](OLLAMA_LOCAL_AI.md), [AI recipe draft](V15_AI_RECIPE_DRAFT.md)
- [Quản lý không gian](V15_SPACES.md), [Nhập URL](V15_RECIPE_IMPORT.md), [Kế hoạch linh hoạt](V15_PLAN_TIMING.md)
- [Ollama local FAQ](https://docs.ollama.com/faq), [Model Instruct](https://ollama.com/library/qwen3:4b-instruct), [Structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
