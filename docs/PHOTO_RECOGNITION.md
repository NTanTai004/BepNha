# Nhận diện thực phẩm không cần API key

Bếp Nhà dùng [COCO-SSD for TensorFlow.js](https://github.com/tensorflow/tfjs-models/tree/master/coco-ssd), model `lite_mobilenet_v2`, chạy suy luận trên thiết bị. Dependency và phiên bản được khóa trong package-lock. Lúc build/dev, script tải 6 tệp weights công khai từ TensorFlow, kiểm tra SHA-256 đã khóa trong `scripts/photo-model-lock.json`, phục vụ cùng origin. Nếu không tải được, ứng dụng thử nguồn chính thức ở lần nhận diện và luôn cho nhập tay khi không khả dụng. Không đưa weights vào GitHub. Ảnh phân tích không chuyển tới kho mô hình. Thiết bị không hỗ trợ WebGL chuyển sang CPU; nếu tải/suy luận lỗi, nhập tay luôn khả dụng.

Chỉ đề xuất nhãn thực phẩm thuộc các lớp được hỗ trợ: chuối, táo, cam, bông cải, cà rốt, sandwich, hot dog, pizza, donut, bánh ngọt. Không phải bộ nhận diện mọi thực phẩm Việt Nam. Kết quả xác suất trên ảnh mẫu không đại diện độ chính xác toàn bộ dữ liệu. Không suy đoán số lượng, khối lượng, tình trạng an toàn hoặc hạn dùng. Gộp nhiều phát hiện cùng tên thành một gợi ý, người dùng quyết định từng dòng bản nháp.

Mô hình miễn phí, không có chi phí API inference. Xem mã nguồn/thông tin giấy phép của dự án TensorFlow.js ở liên kết phía trên.
