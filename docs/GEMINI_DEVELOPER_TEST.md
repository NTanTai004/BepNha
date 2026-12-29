# Kiểm thử trợ lý Gemini v1.3 (chỉ môi trường phát triển có dữ liệu thử)

Trợ lý Bếp Nhà hỗ trợ hai chế độ phân biệt rõ:

- **Thuật toán kho** (mặc định, không cần API key): danh sách lô sắp hết hạn/mốc tham khảo, công thức đã được kiểm tra, số lượng còn/thiếu. Đây **không phải** hội thoại sinh văn bản tự do.
- **Gemini** (tùy chọn): trả lời tự do bằng tiếng Việt từ câu hỏi, ảnh chụp dữ liệu kho hiện tại, mục tiêu/khẩu phần, công thức đã kiểm tra, thực đơn và nhu cầu 7 ngày, quy tắc nguyên liệu tổng hợp cho người dùng đã chọn. Kết quả mô hình chỉ là tham khảo; bảng hạn dùng và các công thức dùng để lên món luôn được tính bằng SQL/thuật toán độc lập. Không tự thay đổi kho, thực đơn, dữ liệu hoặc tin nhắn.

## Điều kiện trước khi bật

Đây là tích hợp **kiểm thử đồ án dành cho người phát triển từ 18 tuổi**, không phải lời khẳng định đã đủ điều kiện triển khai dịch vụ AI cho gia đình/người tiêu dùng. Điều khoản Gemini Developer API giới hạn mục đích sử dụng và vùng cung cấp; đặc biệt không cho phép dịch vụ hướng tới hoặc có khả năng được người dưới 18 tuổi truy cập. Không bật cho ứng dụng công khai/nhóm gia đình trước khi người vận hành kiểm tra điều khoản và phạm vi triển khai phù hợp.

Gói miễn phí có thể dùng dữ liệu đầu vào/đầu ra để cải thiện dịch vụ và có người đánh giá nội dung. **Chỉ dùng dữ liệu giả lập, phi cá nhân, không nhạy cảm, không bí mật** (ví dụ kho thử chứa gạo, cà rốt với lượng/ngày giả lập), không gửi tên thật, email, số điện thoại, địa chỉ, dữ liệu sức khỏe, thông tin tài chính, ảnh hóa đơn riêng hoặc chat gia đình. Không dùng sự đồng ý để thay thế các điều khoản của nhà cung cấp.

Ứng dụng chỉ bật cấu hình Gemini nếu đáp ứng đồng thời:

- Có API key lưu riêng tại backend.
- `GEMINI_TEST_MODE=1` (người vận hành chủ động bật kiểm thử).
- `HOST` loopback (`127.0.0.1`, `localhost` hoặc `::1`), không phải `NODE_ENV=production`.
- **Chỉ chạy trên demo cô lập:** BEPNHA_LOCAL_DEMO=1 và cơ sở dữ liệu local-test. Người vận hành chủ động cấu hình môi trường thử nghiệm cho người phát triển từ 18 tuổi và chỉ dùng dữ liệu giả lập. Chat tự động gửi cả `allow_provider: true` và `synthetic_data: true` khi chế độ Gemini tự động bật. Không còn checkbox từng lượt. Nút Tắt AI giữ chế độ thuật toán trong phiên trình duyệt. Backend vô hiệu hóa provider trên cơ sở dữ liệu thật; không thể bật lại bằng flag phía client.
- Không gửi lịch sử chat nhóm hoặc dữ liệu người khác. Chỉ dùng tối đa bốn cặp hỏi/đáp riêng trước đó đã sử dụng Gemini thành công trong đúng cuộc trò chuyện này. Những lượt chưa đồng ý hoặc dùng thuật toán không được gửi ngược lại. Tên thực phẩm/nhập liệu có thể chứa chuỗi tự do nên bộ lọc email/token/số điện thoại/mã định danh chỉ là biện pháp bổ sung, **không thay thế việc chuẩn bị dữ liệu thử**.

Các tài liệu chính thức được đối chiếu ngày 28/12/2026:

- [Gemini Developer API terms](https://ai.google.dev/gemini-api/terms) — tuổi, phạm vi sử dụng, xử lý dữ liệu ở gói miễn phí.
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) — giá và mô hình hỗ trợ gói miễn phí.
- [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) — mô hình mặc định hiện tại.
- [Gemini 2.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-2.5-flash-lite) — tài liệu hiện khuyến nghị dự án mới chuyển sang mô hình mới hơn; quyền truy cập 2.5 hạn chế với người đã sử dụng trước đó.
- [GenerateContent API](https://ai.google.dev/api/generate-content) — REST API chính thức.

Gói miễn phí và quota phụ thuộc tài khoản/dự án/model/vùng và có thể thay đổi; không đảm bảo mọi API key mới đều có quota miễn phí. Nếu tài khoản không được cấp quyền, **không bật billing, mua credit hoặc đổi sang gói trả phí khi chưa có quyết định của chủ dự án**. Dùng chế độ thuật toán hoặc kiểm thử mock.

## Thiết lập trên máy Windows

1. Vào [Google AI Studio API keys](https://aistudio.google.com/api-keys) trên máy của mình. Chọn dự án riêng, kiểm tra gói/giới hạn được cấp ở tài khoản. Tạo API key nếu có quyền.
2. Thêm vào **file .env riêng** tại thư mục gốc dự án (không sửa file .env.example bằng giá trị thật, không gửi key qua chat, không push GitHub):

   ```dotenv
   HOST=127.0.0.1
   GEMINI_TEST_MODE=1
   GEMINI_API_KEY=DIEN_KEY_TAI_MAY_CUA_BAN
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

   Không thay đổi các cấu hình DB/Auth đã có. Không đặt khóa trong biến môi trường Vite phía trình duyệt. Đảm bảo không chạy NODE_ENV=production. Bắt buộc thử trong local demo; kho demo dùng dữ liệu giả lập, không sử dụng tài khoản thật.
3. Chạy tùy chọn `npm.cmd run test:gemini:live` để thực hiện một yêu cầu văn bản với fixture tổng hợp cố định, không truy cập CSDL. Chỉ chạy khi chấp nhận xử lý dữ liệu thử và quota. Sau đó dừng server cũ, chạy `$env:BEPNHA_LOCAL_DEMO='1'` rồi `npm.cmd start`. Mở `http://127.0.0.1:3000`. Không bật `GEMINI_TEST_MODE` trên server công khai. Nếu sửa model, chỉ chọn model hiện trong AI Studio có quota miễn phí.
4. Mở Trợ lý Bếp Nhà. Chọn mục tiêu (ví dụ dùng thực phẩm gần mốc), số phần. Nhập câu hỏi thử:
   - "Tìm tất cả nguyên liệu sắp hết hạn trong 3 ngày và đề xuất món ăn phù hợp."
   - "Tôi muốn nấu món khác dùng những nguyên liệu đó, có cách nào không?"
   - "Thực đơn tuần này cần mua thêm gì?"
5. Chỉ nhập dữ liệu giả lập. Thanh trạng thái hiện Gemini tự động; bạn có thể tắt để không gửi lượt tiếp theo. Nếu Gemini thành công, tin trả lời mang nhãn **Gemini · gợi ý tham khảo**; nếu thiếu key, tắt AI, hết quota, mạng lỗi hay bị chặn, ứng dụng dùng kết quả thuật toán và thông báo nguyên nhân cụ thể. Không coi thuật toán là Gemini.
6. Xem bảng "Kho đã kiểm tra" dưới câu trả lời: hạn trên nhãn ưu tiên hơn mốc tham khảo; lô quá hạn thật không đề xuất sử dụng. Kiểm tra lượng ước tính được ghi rõ, chưa rõ ngày không được xem là đảm bảo an toàn. Bấm chọn công thức đã kiểm tra nếu cần lên món và xác nhận ở giao diện riêng.

## Khi Gemini không tự sinh câu trả lời

Trước tiên, xác định server đang chạy kho thật hay demo, không cần xem hoặc gửi key:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/config | Select-Object demo,dataSource,geminiEnabled,geminiStatus
```

- `live_data_disabled`: đang dùng Supabase. Không gọi Gemini Developer API với dữ liệu thật.
- `test_mode_disabled`: chưa bật `GEMINI_TEST_MODE=1`, không bind loopback hoặc đang production.
- `missing_key`: thiếu key ở server; sửa .env riêng, không chia sẻ key.
- `ready`: Gemini đã được bật cho demo; nếu thanh chat hiển thị Thuật toán kho, bấm Bật AI để đổi từ trạng thái tắt đã lưu trong phiên. Nếu một tin nhắn cũ báo fallback, gửi câu hỏi thử **mới**; lịch sử lưu tình trạng tại thời điểm trả lời, không tự viết lại.

`ready` không chứng minh kết nối thành công. Chạy `npm.cmd run test:gemini:live` để kiểm tra đúng một yêu cầu giả lập với key. Dừng server, đặt cả `$env:BEPNHA_LOCAL_DEMO='1'` và `$env:GEMINI_TEST_MODE='1'`, rồi chạy `npm.cmd start` để mở lại demo. Kết quả thực vẫn phải mang nhãn Gemini; lỗi mạng/quota/đầu ra bị chặn luôn ghi rõ fallback.

## Phạm vi triển khai và nghiệm thu

- REST endpoint chỉ thực hiện một request văn bản có giới hạn thời gian và tốc độ; không gọi công cụ, không duyệt web, không cho mô hình truy cập API nội bộ hay khóa DB.
- Không để model tự tính lại trạng thái nguyên liệu đã được thuật toán kiểm tra. Món AI tự sáng tạo là gợi ý cần xem lại, không phải công thức đã xác minh.
- Với kho lớn, dữ liệu gửi Gemini được giới hạn, ưu tiên lô gần/qua mốc và có số lượng bản ghi bị lược bỏ. Bảng lô gần/qua hạn trong ứng dụng vẫn được lấy đầy đủ từ SQL.
- `node --test tests/ai-chat.test.mjs` kiểm tra mô hình phản hồi giả lập trên HTTP thật và SQL PGlite cô lập, quyền phạm vi, luồng đồng ý, lịch sử, ngày/lượng, không đổi kho, khóa không lộ, lỗi/quota. Các test **không** chứng minh Gemini thật đã chạy, chất lượng sinh văn bản hoặc quota API key của người dùng.
- Sau khi có key và được phép chạy test với kho giả lập, kiểm tra thủ công `structured_result.provider === "gemini"` cùng nội dung hợp lý. Đừng ghi/log toàn bộ payload có khóa/token hoặc gửi dữ liệu sản xuất vào CI.
