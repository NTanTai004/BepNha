# Bếp Nhà 1.9.0 — Tách hội thoại, tra cứu và lập công thức

## Nguyên nhân

1. Luồng v1.8 nhầm yêu cầu nhiều công thức mới với yêu cầu tham chiếu các món Internet đã tìm; lời đáp "bạn muốn tạo món nào" xuất hiện ngay cả khi người dùng đã yêu cầu tìm món.
2. Tin nhắn tiếp theo chỉ gồm tên món (không lặp động từ) dễ bị xử lý thành câu hỏi kho. Dữ liệu kho và công thức đã lưu khi đó làm lệch mục đích.
3. Từ bị đánh dấu “Không thích” trong câu trả lời tự do bị coi như lý do từ chối toàn bộ. Không thích không phải tránh/dị ứng. Quét từ khóa đơn thuần cũng không đủ để hiểu ngữ nghĩa.
4. Phạm vi prompt và mặc định cũ thiên về món đã có trong kho, không phù hợp với câu hỏi thông thường.

## Hành vi mới

- Trò chuyện tự nhiên là mặc định cho câu hỏi thông thường, kể cả kiến thức ngoài nấu ăn. Qwen3 4B Instruct là mô hình đã huấn luyện sẵn chạy Ollama tại máy, không phải tự huấn luyện của Bếp Nhà. Trợ lý không có Internet tổng quát và không đảm bảo mọi câu trả lời đúng; nếu không biết hoặc AI không sẵn sàng, báo rõ và gợi ý cách hỏi khác, không lái sang kho.
- Chỉ luồng kiểm tra kho, hạn, thực đơn đã lập, hoặc điều kiện “không mua thêm” áp dụng cho yêu cầu món ăn mới sử dụng dữ liệu kho. Khẩu vị chỉ gửi khi có liên quan đến đề xuất/cách nấu; không đưa vào câu hỏi kiến thức chung. Không thích là ưu tiên, tránh/dị ứng vẫn là điều kiện loại trừ khi đề xuất món.
- Tìm và lập công thức có luồng riêng. Một lượt có thể soạn tối đa ba bản nháp, giữ tên món chỉ định, nguyên liệu, định lượng và cách chế biến. Không giới hạn vào nguyên liệu đang có. Nguyên liệu chưa có ID hoặc đơn vị chưa khớp được đánh dấu cho người dùng sửa/chọn/tạo mới; không tự suy diễn hoặc tự ghi dữ liệu. Các cách diễn đạt tương đương như “viết giúp mình cách làm đậu hũ sốt nấm cho hai người nhé” cũng mở bản nháp; số phần nêu trực tiếp được ưu tiên. Khi yêu cầu công thức mới sau lượt trước, tránh lặp lại tên đã đề xuất. Nếu nhắc đến món đã chọn, tham chiếu hội thoại riêng hiện tại. Khi nhập danh sách tên món, mỗi món được sinh và kiểm tra độc lập; có thể phối hợp bản nháp AI cùng bản mẫu được ghi rõ nếu chỉ một món gặp lỗi.
- Khi truy vấn Internet, chỉ TheMealDB với từ khóa công khai và nguồn thật. Nếu không có kết quả phù hợp, báo không có nguồn xác minh và gợi ý chuyển Tự động để soạn nháp từ kiến thức mô hình; không giả link.
- Công thức sinh ra còn được kiểm tra tính nhất quán giữa nguyên liệu và bước nấu, lượng nước tối thiểu đối với món canh nếu số liệu rõ, thành phần chủ đạo/tạo vị đặc trưng; với món có bản tham chiếu Bếp Nhà, AI nhận thêm công thức nền đã soạn thủ công. Đây là kiểm tra bảo thủ, không xác minh được mọi sáng tạo hay an toàn thực phẩm. Khi model không tạo được bản nháp hợp lệ (lỗi/timeout/không đúng tên hoặc điều kiện), có thể hiển thị công thức mẫu Bếp Nhà phù hợp nếu có, ghi rõ **không phải AI hoặc công thức Internet**. Nếu mẫu không phù hợp thì xin lỗi và hướng dẫn câu hỏi khác, không thay món bừa. Qwen3 4B chạy CPU có thể cần vài phút cho ba công thức; thời gian chờ tối đa có giới hạn, không tự động tải model hay gọi Gemini. 
- Không lưu nháp vào thư viện hay trừ kho trước xác nhận; mỗi thẻ mở riêng để kiểm tra/lưu. Không thêm bảng hoặc migration, giữ nguyên cấu hình.

## Kiểm thử lại

Chạy `npm.cmd test`, `npm.cmd run test:e2e:v19`. 
Để chạy kiểm thử **Ollama thật** (chỉ dữ liệu giả lập tách biệt, không dùng CSDL thật), mở Ollama như cũ rồi:
```powershell
npm.cmd run test:ai:v19:live
```
Kịch bản hỏi đúng chuỗi "xin chào, giúp tôi tìm 3 công thức mới liên quan đến món canh và lập công thức cho tôi"; "canh chua, canh rau củ, canh gà"; "giúp tôi tìm các công thức mới". Kiểm tra nhãn provider: ollama là model sinh; recipe_samples là mẫu dự phòng.

## Cập nhật

Kiểm tra bản hiện tại bằng `node -p "require('./package.json').version"` trước khi giải nén. Nếu là 1.8.0, dừng Node bằng Ctrl+C, giữ Ollama, giải nén ZIP 1.8→1.9 đè vào thư mục dự án chứa package.json. ZIP kèm dist đã build, không chứa .env/CA/dữ liệu riêng. Không tải lại model, không chạy SQL. Khởi động `npm.cmd start`, Ctrl+F5. Nếu bản thấp hơn, lần lượt cập nhật các bản còn thiếu hoặc dùng bản nguồn đầy đủ; không chỉ ghi đè delta mới nhất.

### Kết quả kiểm thử trước phát hành

- Thử qua HTTP và CSDL cô lập đúng chuỗi ba câu trong ảnh: ba lượt đều trả đủ ba bản nháp, không hiện danh sách món kho; kiểm tra riêng người dùng không có công thức nguyên liệu trong kho, tránh sữa/chuối, cá chỉ không thích, bản nháp không ghi dữ liệu. Kiểm thử fixture có lỗi JSON, nguyên liệu cần tránh, mô hình không phản hồi và câu hỏi kiến thức chung: đạt.
- Chromium 390px: ba lượt nối tiếp, 9 thẻ công thức tách riêng, mở đúng thẻ kiểm tra và chưa ghi kho/thư viện (PASS). Kiểm thử hồi quy AI riêng tư, nguồn Internet, điều chỉnh/loại bỏ kho và giao diện Ollama trước đây được chạy lại.
- Đã tải và thực sự chạy Ollama 0.40.26 + Qwen3 4B Instruct trên CPU máy thử, không dùng dữ liệu Supabase thật. Chuỗi 3 lượt nêu ở trên: model thật sinh đủ 3 món canh ở lượt 1 (112 giây) và 3 công thức ở lượt 3 (173 giây); lượt 2 gặp lỗi runner 500, 3 công thức mẫu đúng tên được trả thay thế, ghi rõ không phải AI. Không tự ghi dữ liệu. Sau lần này, luồng nhiều tên món được chia thành từng tác vụ nhỏ, giữ công thức hợp lệ ngay cả khi một tác vụ không thành công. Thời gian trên máy có GPU có thể khác; không cam kết độ chính xác tuyệt đối như một mô hình lớn.

- Sau khi thử model thật nhiều tên món riêng, phát hiện một số bản nháp có tên đúng nhưng cách làm thiếu hợp lý (ví dụ canh chua không có chất tạo vị chua, nguyên liệu kê ra không dùng). Bổ sung bộ kiểm tra tính nhất quán và công thức nền; kiểm thử hồi quy các tình huống này. Câu hỏi kiến thức chung được định tuyến đúng đến Qwen3 thật, nhưng mô hình nhỏ vẫn có thể đưa ra chi tiết kiến thức không chính xác. Không quảng cáo kết quả như GPT hoặc bảo đảm mọi câu trả lời đúng.
- Kiểm tra thêm biến thể câu yêu cầu viết cách làm và số người, cùng nguyên liệu chỉ có số hoặc nguyên liệu danh mục được nhắc trong bước nhưng không khai báo; từ chối bản nháp lỗi và dùng công thức mẫu có nhãn khi phù hợp. Không tự đổi sang món khác.
