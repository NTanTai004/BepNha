# Bếp Nhà v1.1 — bằng chứng kiểm thử CI

Commit được nghiệm thu: dca79f58c1514237621542243b1a3df7968b085d.

- [Run 52251483524](https://github.com/NTanTai004/BepNha/actions/runs/52251483524): 4/4 jobs SUCCESS, main, cùng SHA và cùng tổng; không cộng hai lần.
- [Run 52250101101](https://github.com/NTanTai004/BepNha/actions/runs/52250101101): 4/4 jobs SUCCESS, release/v1.1.
- [Build/API](https://github.com/NTanTai004/BepNha/actions/runs/52250101101/job/161579139712): 39/39 unit, 90/90 SQL, 47/47 HTTP, 4/4 realtime, 6/6 regression, 4/4 upgrade, 5/5 pantry, 13/13 integrated.
- [Native concurrency](https://github.com/NTanTai004/BepNha/actions/runs/52250101101/job/161579139464): 3/3, transaction waits, second fails on insufficient stock, 130g remains and no double deduction.
- [Native TLS](https://github.com/NTanTai004/BepNha/actions/runs/52250101101/job/161579139754): 8/8, disposable PostgreSQL 17, synthetic Auth endpoint, verified TLS; no real Supabase Auth or push.
- [Chromium](https://github.com/NTanTai004/BepNha/actions/runs/52250101101/job/161579139715): 17/17 old active, 4 retired, 8/8 v1.1; 25/25 active, no failures.
- [Synthetic screenshots and JSON](https://github.com/NTanTai004/BepNha/actions/runs/52250101101/artifacts/18030857774), retention 14 days. No private user data.

## Các lần CI trước phát hành (không tính vào tổng)

| Run | Tình trạng | Phân tích / khắc phục |
|---|---|---|
| 52247034583 | 3/4 job pass; 14 browser PASS, 3 FAIL, 4 retired | Selector recipe và shopping không phù hợp UI mới; lỗi ledger phát sinh vì chưa nấu. |
| 52247407689 | 3/4; 14/17 old, 1/8 new | Nhãn select gộp option/hint làm tên truy cập không chính xác; cải thiện Field aria-label/description và selector. |
| 52248724558 | 3/4; 16/17 old, 7/8 new | Phát hiện modal xác nhận mua mất khỏi render khi refactor; khôi phục. Ảnh custom hiện đúng trong screenshot nhưng test dùng sai dấu phân cách data URI; sửa assertion và giữ test. |
| 52250101101 | 4/4; 17/17 + 8/8 | Rerun toàn bộ, 0 FAIL. |

Bộ tích hợp v1.1 lần đầu 12/13 do test cung cấp PNG 595px vượt giới hạn 512px; thay fixture hợp lệ và chạy lại 13/13. Không nới điều kiện ảnh. Tái hiện baseline v1.0.1: [v11_baseline_repro.md](v11_baseline_repro.md).

## Các dòng tổng kết đã quan sát

```text
# tests 39
# pass 39
# fail 0
PASS 45 business assertions
PASS 27 fresh-install smoke checks (mock Auth environment)
QA SUMMARY {"PASS":47,"FAIL":0,"BLOCKED":0,"NOT RUN":0}
QA REALTIME SUMMARY 4/4
REGRESSION HTTP SUMMARY {"PASS":6,"FAIL":0}
V1.1 UPGRADE SUMMARY {"PASS":4,"FAIL":0}
PANTRY V1.1 HTTP PASS
V11 QA SUMMARY {"PASS":13,"FAIL":0}
NATIVE TLS RUNTIME 8/8 PASS
QA UI SUMMARY {"PASS":17,"FAIL":0,"BLOCKED":0,"NOT RUN":0,"RETIRED":4}
V11 UI SUMMARY {"PASS":8,"FAIL":0}
```
