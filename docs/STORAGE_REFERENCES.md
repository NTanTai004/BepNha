# Nguồn mốc bảo quản tham khảo

Nguồn chính thức: [FoodSafety.gov – Cold Food Storage Chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts), tra cứu ngày 27/12/2026. Bảng nêu phạm vi bảo quản ở ngăn mát không quá 4°C; các mốc ở ứng dụng là đầu khoảng thời gian của loại thực phẩm thích hợp để nhắc kiểm tra, không phải hạn sử dụng in trên bao bì hay chứng nhận thực phẩm an toàn.

Migration tùy chọn `database/06_verified_storage_reference.sql` thêm 2 hướng dẫn (gà tươi sống và heo dạng miếng tươi sống, không xay; điều kiện bảo quản nêu rõ). Chạy sau smoke 05; không tự động áp dụng nếu người dùng không xác nhận trạng thái chế biến và điều kiện bảo quản thực tế. Chưa bao quát mọi nhóm thực phẩm hoặc hoàn cảnh địa phương. Các thực phẩm khác giữ ngày thực tế do người dùng xác nhận hoặc mốc tham khảo tự khai có ghi chú nguồn.

Nếu điều kiện bảo quản không rõ, ưu tiên kiểm tra tình trạng và hướng dẫn trên nhãn/nguồn phù hợp, không suy diễn ngày. Không sửa `actual_expiry_on` khi thêm/chỉnh mốc tham khảo.
