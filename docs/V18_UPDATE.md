# Bếp Nhà 1.8.0 — Kho, loại bỏ thực phẩm và cải thiện hội thoại AI

Bản này xử lý phản hồi thực tế của người dùng sau v1.7.0. Các thao tác ghi kho sử dụng sổ giao dịch hiện có; không thay đổi schema PostgreSQL, không cần migration hoặc xóa dữ liệu cũ.

## 1. Kho và cảnh báo hết hạn

- Chọn một lô chưa quá hạn trên nhãn, dùng **Chỉnh lượng còn lại** để nhập số lượng tuyệt đối, kể cả 0. Đây là điều chỉnh tồn chứ không phải lượng muốn sử dụng. Lượng bằng 0 sẽ không còn hiển thị trong kho đang dùng, nhưng lịch sử nhập/xuất vẫn được giữ.
- Nếu đã qua ngày hạn ghi trên nhãn, ứng dụng cảnh báo ở trang chủ, kho và chuông thông báo. Có thể chọn **Loại bỏ** tại lô đó, kiểm tra lượng và lý do, rồi xác nhận. Không trừ kho nếu hủy hoặc chưa xác nhận. Không coi mốc bảo quản tham khảo là hạn thật.
- Hệ thống kiểm tra số lượng lô đã thay đổi bởi thành viên khác trước khi ghi nhận; yêu cầu làm mới nếu số liệu cũ. Khóa giao dịch và khóa yêu cầu chống trừ kho hai lần.
- Nhắc tự động vẫn yêu cầu worker chạy; thông báo đẩy cần cấu hình VAPID/quyền thông báo. Cảnh báo đang có trong ứng dụng không phụ thuộc worker.

## 2. Thống kê loại bỏ

- Trang **Thống kê** hiển thị riêng nguyên liệu đã loại bỏ, lượng/đơn vị, lý do, ngày giờ và giá trị hao phí theo giá đã ghi nhận của lô (nếu biết). Không cộng g, ml, quả vào cùng một lượng tổng; không giả định giá bằng 0 nếu chưa có giá.
- Xác nhận loại bỏ khác với xác nhận đã nấu hoặc sửa lệch số lượng. Dữ liệu lấy từ lịch sử giao dịch đã ghi nhận, lọc theo ngày của kho; giữ lịch sử kể cả khi lượng còn lại bằng 0.

## 3. Trợ lý AI

- Khi nói về món được nêu cụ thể, ví dụ “Tìm công thức món liên quan đến gà rán”, tra cứu tên và phương pháp chế biến liên quan; không trả công thức cháo, cơm hay gà hầm chỉ vì có chữ gà. Nếu TheMealDB không có kết quả phù hợp, nói rõ.
- Internet chỉ hiển thị tên và thông tin đúng nguồn gốc, kèm URL đã xác minh theo ID; không tự dịch sai tên món hoặc bịa đường dẫn. TheMealDB là cơ sở công thức giới hạn, không phải tìm kiếm toàn bộ Internet. Không gửi khẩu vị, ID người dùng, nội dung chat hoặc số lượng kho lên API công khai.
- Khi yêu cầu “giúp tôi tạo công thức cho 3 món đó”, trợ lý tham chiếu các thẻ công thức vừa tìm và cho chọn từng món để soạn bản nháp. Bản nháp theo nguồn được xem lại, điền trường còn thiếu và xác nhận lưu; không tự ghi thư viện hay trừ tồn kho. Không dùng công thức của người khác/hội thoại khác.
- Câu hỏi chung về nấu ăn hoặc gợi ý thực đơn theo khẩu vị có thể sử dụng kiến thức mô hình Ollama cục bộ, không bị ép phải liệt kê nguyên liệu kho. Kiến thức AI không đồng nghĩa với dữ liệu đã kiểm chứng trên Internet hay thông tin đã xác thực theo kho. Nếu hỏi kho/thực đơn đang có, dữ liệu đúng phạm vi và thuật toán vẫn là nguồn kiểm tra; gợi ý tại trang Thực đơn và Gợi ý món vẫn dùng công thức đã lưu.
- Giữ thông tin khẩu vị, kiêng và nhóm người ăn được chọn khi tư vấn. Khối chi tiết kiểm tra được thu gọn để không chiếm mỗi đoạn chat; có thể mở xem khi cần. Lịch sử AI tách biệt từng tài khoản; các điều kiện dị ứng/cần tránh không tự bị bỏ. Lọc chữ không bảo đảm an toàn dị ứng — hãy kiểm tra nhãn và nguyên liệu thực tế.
- Khi Ollama không sẵn sàng, báo rõ; không dùng một danh sách món kho không liên quan làm câu trả lời cho câu hỏi nấu ăn chung. Mô hình cục bộ vẫn có giới hạn; có thể cần hỏi rõ hoặc thử lại.

## 4. Cập nhật Windows (từ v1.7)

Dừng server Node bằng Ctrl+C, giữ Ollama đang chạy. Giải nén ZIP cập nhật đè lên thư mục chứa package.json (ví dụ D:\DoAn2\BepNha-v1.5), giữ nguyên .env và supabase-ca.crt riêng. Bản cập nhật không có khóa bí mật hoặc thay đổi database. Sau đó:

```powershell
node -p "require('./package.json').version"
npm.cmd start
```

Phiên bản phải là 1.8.0. Mở http://127.0.0.1:3000 và Ctrl+F5. Bản ZIP kèm dist đã build; không cần tải lại model hoặc cài dependency nếu đang dùng v1.7. Nếu tải toàn bộ source từ GitHub (không có dist), chạy npm.cmd ci và npm.cmd run build như README.

## 5. Kịch bản nghiệm thu

1. Nhập lô thử có lượng 2 kg; cập nhật lượng còn lại về 0, xác nhận; kiểm tra lô không còn trong kho và lịch sử tồn tại.
2. Nhập lô thử có hạn nhãn là hôm qua; kiểm tra cảnh báo và nút loại bỏ. Hủy xác nhận một lần; kiểm tra lượng không đổi. Xác nhận lần sau; kiểm tra lô đã giảm và cảnh báo tương ứng biến mất nếu không còn lô quá hạn.
3. Thống kê hôm nay: kiểm tra dòng loại bỏ, lý do và chi phí (chưa có giá nếu lô không nhập giá).
4. Trong chatbot, hỏi đúng câu “Tìm công thức món liên quan đến gà rán”; kiểm tra mỗi tên nguồn phù hợp. Hỏi “giúp tôi tạo công thức cho 3 món đó”; chọn từng nguồn để kiểm tra nháp. Nếu API không trả kết quả, không được tự bịa công thức thay thế.
5. Hỏi “Cách làm gà rán giòn tại nhà?” và “Gợi ý thực đơn theo khẩu vị của tôi”. Kiểm tra trả lời đúng câu hỏi, áp dụng điều kiện đã lưu, mở phần chi tiết khi cần. Tắt Ollama để kiểm tra báo lỗi đúng và bật lại.
6. Hỏi tiếp “Trong kho còn gì?” để xác minh luồng dữ liệu kho vẫn hoạt động. Kiểm tra trên mobile và desktop.

## 6. Kết quả kiểm thử trước phát hành

- Build TypeScript/Vite thành công (cảnh báo kích thước bundle đã có từ trước).
- Node test 104/104; HTTP 47/47; dietary 22/22; hồi quy HTTP 6/6; realtime 5/5; kiểm thử nâng cấp 5/5; bộ SQL cục bộ 90 kiểm tra đạt.
- Chromium: 6/6 nhóm v1.8 (4 kho/thống kê, 2 hội thoại), 4/4 nhóm v1.7 (nguồn Internet, khẩu vị và thực đơn) trên dữ liệu thử. 
- PostgreSQL 17.12 native/TLS 10/10, gồm thử hai yêu cầu cập nhật cùng lô và thử loại bỏ idempotent.
- Tra cứu TheMealDB thật qua HTTPS với đúng câu hỏi “Tìm công thức món liên quan đến gà rán”: trả đúng **Kentucky Fried Chicken**, [nguồn](https://www.themealdb.com/meal/52813), đã kiểm tra lại chi tiết. Đã loại kết quả “Stir-fried chicken with chillies & basil” (gà xào); không bịa thêm món cho đủ số lượng. Phở bò ([nguồn](https://www.themealdb.com/meal/53238)) cũng được tra cứu và kiểm tra lại chi tiết.
- Kiểm thử luồng AI sinh văn bản ở v1.8 dùng phản hồi mô hình giả lập để tái hiện chính xác lỗi và kiểm tra cách định tuyến, câu hỏi, ngữ cảnh, lỗi nguồn, quyền và rà soát bản nháp. Không có Ollama thực trên máy thử phiên bản này do tải runtime bị timeout; model thật đã được người dùng kiểm thử trước đó trên Windows. Chưa nghiệm thu chất lượng mọi câu trả lời của model thật, điện thoại vật lý, Supabase dữ liệu thật hay Web Push gửi thiết bị.
