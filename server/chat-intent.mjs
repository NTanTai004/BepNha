import { normalized } from "../shared/dietary.mjs";
const plain=x=>normalized(x).normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");

// Scope this intent to questions about the assistant/application itself, not
// broad cooking questions like "hãy giới thiệu 3 món chay".
export function wantsAppGuide(question){
 const n=plain(question);
 const subject=/(?:^| )(?:ban|tro ly|ai|bep nha|app|ung dung)(?: |$)/.test(n);
 const guide=/(?:co the (?:giup|lam|ho tro)|giup (?:toi |minh |em )?(?:gi|duoc gi)|lam duoc gi|ho tro (?:gi|duoc gi)|chuc nang|tinh nang|cach su dung|cach dung|su dung (?:app|ung dung)|huong dan su dung|ban la ai)/.test(n);
 return subject&&guide;
}
export const appGuideAnswer = `Mình là trợ lý Bếp Nhà! Mình có thể giúp bạn:
- Kiểm tra thực phẩm trong kho, tìm nguyên liệu gần đến hạn và gợi ý nên ưu tiên dùng gì.
- Gợi ý món ăn dựa trên công thức đã lưu, số phần, khẩu vị và lượng nguyên liệu đang có; chỉ ra phần còn thiếu.
- Tìm công thức mới từ Internet (TheMealDB) kèm nguồn ngay cả khi kho trống, hoặc tạo một bản nháp công thức khi bạn chọn món. Bạn có thể sửa rồi xác nhận lưu vào thư viện.
- Hỗ trợ lên thực đơn cho một bữa, một ngày hoặc cả tuần, xem nguyên liệu cần mua và giải thích cách sử dụng các chức năng.
- Hướng dẫn bạn quản lý kho chung, danh sách mua sắm và tùy chỉnh điều kiện nấu.

Mình chỉ tư vấn và tạo bản nháp khi được yêu cầu; không tự ý trừ kho, lưu công thức, gửi tin nhắn hay thay đổi dữ liệu. Muốn thử ngay, bạn có thể hỏi: “Tối nay ăn gì từ kho hiện tại?” hoặc “Gợi ý 3 món chay đơn giản”.`;
