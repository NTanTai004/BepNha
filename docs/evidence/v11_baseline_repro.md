# Bếp Nhà v1.1 — bằng chứng tái hiện baseline

28/12/2026. SHA nguồn: `1cee0f549c4e7819c17b1ccaf55254607cac41ab` (v1.0.1 trên GitHub; root đã đối chiếu 64 file từ ZIP người dùng, không khác nội dung). Thực hiện Node.js bằng real HTTP loopback + PGlite cô lập, Auth fixture; không truy cập Supabase thật, không có .env. Xác thực profile trước; lấy recipe ID từ chính API list, không tự tạo ID hoặc sửa fixture.

```text
profile 200
seed recipes listed [
  { id: '40000000-0000-0000-0000-000000000002', name: 'Canh rau củ' },
  { id: '40000000-0000-0000-0000-000000000001', name: 'Cơm gà rau củ' },
  { id: '40000000-0000-0000-0000-000000000003', name: 'Trứng sốt cà chua' }
]
seed detail Canh rau củ 422 VALIDATION [ { path: '', message: 'Invalid UUID' } ]
seed detail Cơm gà rau củ 422 VALIDATION [ { path: '', message: 'Invalid UUID' } ]
seed detail Trứng sốt cà chua 422 VALIDATION [ { path: '', message: 'Invalid UUID' } ]
create household status 200
same ID? false household count 1
new room 200
```

- **Tái hiện thành công 3/3 lỗi UUID của công thức mẫu**: GET list cho công thức xuất hiện, GET detail từng ID trả 422. UUID không có version/variant hợp lệ với Zod strict; việc apply recipe vào meal cũng đi qua UUID validation. Các test tạo công thức mới bằng UUID database sinh trước đây không phát hiện lỗi seed.
- **Không tái hiện lỗi tạo chat trong fixture**: POST /spaces tạo household và GET chat đều 200. Không kết luận thao tác thật trên Windows đã đạt. Bản cũ tạo space riêng (khác ID kho cá nhân) là hành vi được xác nhận; v1.1 cần bổ sung conversion cùng ID theo lựa chọn mới của người dùng.
- Đây là baseline trước sửa, không tính là v1.1 PASS. Dùng các ca V11-QA-02/04/05 sau sửa để nghiệm thu; giữ nguyên chứng cứ baseline.
