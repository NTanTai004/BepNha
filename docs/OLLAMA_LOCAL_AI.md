# Chatbot sinh văn bản cục bộ với Ollama (v1.5)

Bếp Nhà dùng chung kho theo quyền nhưng lịch sử hội thoại riêng mỗi tài khoản. Ollama sinh văn bản trên **máy chạy Node.js**, không phải trình duyệt điện thoại và không gọi Gemini. Không có phí API của mô hình cục bộ, nhưng cần dung lượng đĩa/RAM, CPU hoặc GPU và điện. Mô hình không truy cập trực tiếp DB hay có quyền cập nhật kho; bộ lọc và các thẻ công thức vẫn do nghiệp vụ tính. Chất lượng, tốc độ và độ chính xác tùy phần cứng, mô hình và câu hỏi.

## Windows (làm một lần)

1. Tải [Ollama cho Windows](https://ollama.com/download/windows) và cài. Mở terminal PowerShell mới. Theo [hướng dẫn Windows](https://docs.ollama.com/windows), cần Windows 10 22H2 trở lên và khoảng 4 GB cho ứng dụng; model cần thêm không gian.
2. Tải một model dạng local đã được hỗ trợ:
   ```powershell
   ollama pull qwen3:4b-instruct
   ```
   Qwen3 4B Instruct không suy luận dài, dùng khoảng 2,5 GB đĩa riêng model; lựa chọn nhẹ hơn là `qwen2.5:1.5b` (~986 MB), và máy đủ tài nguyên có thể dùng `qwen2.5:7b`. Đây là dung lượng tải, không phải lượng RAM chính xác. Model [4B](https://ollama.com/library/qwen3:4b-instruct) và [Qwen2.5 1.5B](https://ollama.com/library/qwen2.5:1.5b) có giấy phép Apache 2.0. Không dùng model cloud.
3. **Tắt cloud của Ollama** theo [tài liệu chính thức](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features). Từ khay hệ thống Windows, chọn Quit Ollama nếu đang chạy. Trong một PowerShell riêng:
   ```powershell
   $env:OLLAMA_NO_CLOUD='1'
   $env:OLLAMA_HOST='127.0.0.1:11434'
   ollama serve
   ```
   Giữ terminal này mở. Log Ollama phải hiện cloud disabled true. Cách khác là tạo/cập nhật `$HOME\.ollama\server.json` với thuộc tính `"disable_ollama_cloud": true` (giữ các thuộc tính hiện có), mở lại Ollama. Không công khai cổng 11434 ra mạng.
4. Trong file `.env` **ở thư mục BepNha**, thêm (không sửa các giá trị Supabase/DB hiện có):
   ```dotenv
   OLLAMA_ENABLED=1
   OLLAMA_NO_CLOUD=1
   OLLAMA_MODEL=qwen3:4b-instruct
   ```
   Nếu đã tải bản 1.5B thì đổi đúng tên model. Lưu ý: đặt biến trong `.env` của Bếp Nhà chỉ bật kiểm tra cấu hình ở app; không tự tắt cloud của tiến trình Ollama chạy riêng, vì vậy bước 3 luôn cần làm.
5. Cùng thư mục đó, chạy kiểm thử tổng hợp không dùng CSDL:
   ```powershell
   npm.cmd run test:ollama:live
   ```
   Nếu kết quả có văn bản và báo thành công, dừng server Bếp Nhà cũ (Ctrl+C). Chạy với kho thật:
   ```powershell
   Remove-Item Env:BEPNHA_LOCAL_DEMO -ErrorAction SilentlyContinue
   Remove-Item Env:LOCAL_TEST_MODE -ErrorAction SilentlyContinue
   npm.cmd run build
   npm.cmd start
   ```
   Mở http://127.0.0.1:3000, đăng nhập như cũ, mở Trợ lý Bếp Nhà. Thanh trạng thái: **AI cục bộ tự động**, tin trả lời: **AI cục bộ · gợi ý tham khảo**. Không cần tick lại mỗi lượt. Có nút Tắt AI/Bật AI.
6. Kiểm tra cấu hình server không in bí mật:
   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/api/config | Select-Object dataSource,chatProvider,ollamaStatus,ollamaModel,geminiStatus
   ```
   Kho thật: `dataSource=supabase`, `chatProvider=ollama`, `ollamaStatus=ready`. Ready là cấu hình đã bật, không phải kết nối được model: cần chạy smoke ở bước 5. Nếu có model cục bộ nhưng không chạy Ollama, lỗi kết nối, thiếu model, timeout hay model bận, chatbot ghi rõ nguyên nhân và trả kết quả thuật toán (không gắn nhãn AI).

## Chế độ và bảo mật

- Supabase: Gemini Developer API không bao giờ được bật; Ollama (nếu configured) tự động sinh văn bản. Chế độ demo: nếu Gemini được bật đúng điều kiện, ưu tiên Gemini; nếu không, có thể dùng Ollama. Không tự chuyển nội dung kho thật sang API Gemini. Gemini test: [hướng dẫn riêng](GEMINI_DEVELOPER_TEST.md).
- Địa chỉ Ollama là 127.0.0.1:11434 cố định ở backend. Không truyền URL/model do người dùng nhập, không mở công cụ tìm kiếm/web hoặc tự tải model. Kiểm tra danh sách model cục bộ GGUF trước khi gửi prompt. Chỉ nhận câu trả lời cuối cùng dạng JSON đúng schema, không hiện phần suy luận hay văn bản bị cắt do giới hạn sinh. Không follow redirect; chặn tên cloud. Chỉ bật khi người vận hành đã tắt cloud như bước 3.
- API nhận ngữ cảnh kho đã xác thực, tối đa hai cặp hỏi/đáp thành công cùng AI, cùng hội thoại/không gian/chủ sở hữu; không đưa chat nhóm, tên/email/token, ID tài khoản vào ngữ cảnh model. Dữ liệu gửi được thu nhỏ; phản hồi có thể thiếu dữ kiện, bảng kiểm tra kho vẫn đầy đủ. Lượt đang chạy bị giới hạn một trên server để không làm nghẽn máy; lần đầu có thể chậm tới 120 giây, thử model nhỏ hơn nếu timeout.
- Phản hồi model chỉ là tham khảo; nếu phát hiện từ/nhóm kiêng đã cấu hình, thuật toán thay thế câu trả lời. Không bảo đảm an toàn thực phẩm hay dị ứng. Không tự trừ kho hoặc tạo bữa ăn.
- `tests/ollama-chat.test.mjs`: kiểm tra request/response mô phỏng Ollama, Auth fixture, SQL cô lập, quyền riêng tư, history, fallback, không ghi kho. Không phải kiểm thử tốc độ/chất lượng model thực. `npm run test:ollama:live` là smoke thực với dữ liệu giả lập trên máy đã cài Ollama; không gửi dữ liệu thực vào CI.
