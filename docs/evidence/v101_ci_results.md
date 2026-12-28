# Bằng chứng kiểm thử hồi quy v1.0.1 — 28/12/2026

- Code/test: `809dd2c159952b896c75c67be9e0ba487772fa11`.
- Workflow [52224075479](https://github.com/NTanTai004/BepNha/actions/runs/52224075479), bốn job SUCCESS. Test bằng dữ liệu tổng hợp, không dùng tài khoản hay kết nối SQL Cloud thật.
- Artifact browser `bepnha-ui-fixture-evidence` ID 18019979287, 14 ngày, ảnh test tổng hợp và JSON kết quả. Tải ở trang workflow.
- Dưới đây chỉ trích các dòng kết quả, không lưu biến môi trường hoặc credential.

## Job 161496522006

```text
2026-12-28T04:26:18.8315524Z # tests 21
2026-12-28T04:26:18.8316035Z # pass 21
2026-12-28T04:26:18.8316280Z # fail 0
2026-12-28T04:26:20.1236695Z PASS script 01_schema.sql
2026-12-28T04:26:20.1583885Z PASS script 02_functions.sql
2026-12-28T04:26:20.1769180Z PASS script 04_catalog_seed.sql
2026-12-28T04:26:20.3372212Z PASS script 90_demo_seed.sql
2026-12-28T04:26:20.4873324Z PASS 45 business assertions
2026-12-28T04:26:20.4873799Z 01 PASS 46 portable tables
2026-12-28T04:26:20.4874204Z 02 PASS 100 portable foreign keys
2026-12-28T04:26:20.4875047Z 03 PASS Unit normalization kg → g (200 + 150)
2026-12-28T04:26:20.4876037Z 04 PASS Initial rice stock 350g
2026-12-28T04:26:20.4876854Z 05 PASS Plan two meals: 500 needed, 350 stock, 150 shortage (no depletion)
2026-12-28T04:26:20.4877555Z 06 PASS Intake confirmation retry returns original operation
2026-12-28T04:26:20.4878348Z 07 PASS Outsider, global admin without membership, and viewer writes denied
2026-12-28T04:26:20.4878945Z 08 PASS Stale meal revision does not modify stock
2026-12-28T04:26:20.4879546Z 09 PASS Negative, duplicate, and missing explicit actual lines rejected
2026-12-28T04:26:20.4880808Z 10 PASS Multi-ingredient insufficient stock rolls back earlier lot deductions and operation
2026-12-28T04:26:20.4881561Z 11 PASS FEFO real quantity 220 → A 0g, B 130g; meal cooked
2026-12-28T04:26:20.4881937Z 12 PASS Immutable FEFO movements -200g and -20g
2026-12-28T04:26:20.4882351Z 13 PASS Meal retry even new request key returns same operation; no double deduction
2026-12-28T04:26:20.4882795Z 14 PASS Remaining meal needs 250g, shortage recalculated to 120g
2026-12-28T04:26:20.4883182Z 15 PASS Checklist tick alone does not change inventory
2026-12-28T04:26:20.4883572Z 16 PASS Confirm purchase 120g once, stock 250g, no remaining shortage
2026-12-28T04:26:20.4883931Z 17 PASS Purchase retry returns same stock operation
2026-12-28T04:26:20.4884353Z 18 PASS Receipt explicitly linked to previously imported shopping item is rejected
2026-12-28T04:26:20.4884824Z 19 PASS Duplicate fingerprint requires explicit review; no automatic merge
2026-12-28T04:26:20.4885288Z 20 PASS Second meal consumes remaining 250g; zero stock, no pending shortage
2026-12-28T04:26:20.4885767Z 21 PASS Intake invalid count↔mass unit rolls back all rows
2026-12-28T04:26:20.4886165Z 22 PASS Unreadable OCR/photo remains draft; no auto inventory write
2026-12-28T04:26:20.4886520Z 23 PASS Cross-space intake location FK rejected
2026-12-28T04:26:20.4886839Z 24 PASS Immutable inventory ledger cannot be edited
2026-12-28T04:26:20.4887241Z 25 PASS Expiry/reference/unknown/estimated quantities displayed separately
2026-12-28T04:26:20.4887740Z 26 PASS Actual expired lot cannot be consumed even with reference override; discard allowed
2026-12-28T04:26:20.4888416Z 27 PASS Future meal forecast excludes lot expiring before that date
2026-12-28T04:26:20.4888937Z 28 PASS Actual cook FEFO: future-date real lot then unknown estimated lot; past reference excluded
2026-12-28T04:26:20.4889530Z 29 PASS Past reference only eligible after explicit acknowledgement; past actual date still excluded
2026-12-28T04:26:20.4890033Z 30 PASS Positive adjustment creates separate lot, retries idempotent
2026-12-28T04:26:20.4890409Z 31 PASS Reused key different payload and overdraw rejected
2026-12-28T04:26:20.4890740Z 32 PASS Widget personalization isolated per user
2026-12-28T04:26:20.4891080Z 33 PASS Chat retry deduplicated by room, sender, client key
2026-12-28T04:26:20.4891465Z 34 PASS New member sees no earlier messages, pins or recipient metadata
2026-12-28T04:26:20.4892104Z 35 PASS Old attachment/reaction/share/reply target inaccessible
2026-12-28T04:26:20.4892569Z 36 PASS Visible reply is sanitized when parent predates membership; visible share works
2026-12-28T04:26:20.4892992Z 37 PASS New member may reply/react/read visible messages
2026-12-28T04:26:20.4893347Z 38 PASS Chat push eligible for active member with push enabled
2026-12-28T04:26:20.4893663Z 39 PASS Mute suppresses chat push
2026-12-28T04:26:20.4894052Z 40 PASS Revoked member loses stored history, message attachment and queued push access
2026-12-28T04:26:20.4894547Z 41 PASS Rejoin resets cutoff, old messages/pins/queued notifications inaccessible
2026-12-28T04:26:20.4895047Z 42 PASS Only new post-rejoin message visible, old reply parent hidden, unread count reset
2026-12-28T04:26:20.4895447Z 43 PASS Post-rejoin pin and read cursor work
2026-12-28T04:26:20.4895798Z 44 PASS Private AI history not readable by another household member
2026-12-28T04:26:20.4896191Z 45 PASS All lot balances reconcile to immutable signed movements
2026-12-28T04:26:21.1981576Z PASS production-overlay script 01_schema.sql
2026-12-28T04:26:21.2221093Z PASS production-overlay script 02_functions.sql
2026-12-28T04:26:21.2599322Z PASS production-overlay script 03_supabase.sql
2026-12-28T04:26:21.2777059Z PASS production-overlay script 04_catalog_seed.sql
2026-12-28T04:26:21.3057791Z PASS 27 fresh-install smoke checks (mock Auth environment)
2026-12-28T04:26:21.3058646Z PASS PostgreSQL >= 15 : true expected true
2026-12-28T04:26:21.3059414Z PASS Base tables : 46 expected 46
2026-12-28T04:26:21.3060452Z PASS Base columns : 351 expected 351
2026-12-28T04:26:21.3061241Z PASS Foreign keys incl. Supabase Auth : 101 expected 101
2026-12-28T04:26:21.3062012Z PASS RLS enabled tables : 46 expected 46
2026-12-28T04:26:21.3062516Z PASS Auth FK target : true expected true
2026-12-28T04:26:21.3063004Z PASS Auth user id mandatory : NO expected NO
2026-12-28T04:26:21.3063513Z PASS Anonymous schema access : false expected false
2026-12-28T04:26:21.3064097Z PASS Authenticated schema access : false expected false
2026-12-28T04:26:21.3064677Z PASS Service API schema access : false expected false
2026-12-28T04:26:21.3065239Z PASS Anonymous inventory SELECT : false expected false
2026-12-28T04:26:21.3065792Z PASS Client cooking RPC EXECUTE : false expected false
2026-12-28T04:26:21.3066323Z PASS Backend stock UPDATE : false expected false
2026-12-28T04:26:21.3066885Z PASS Backend raw group chat SELECT : false expected false
2026-12-28T04:26:21.3067482Z PASS Backend cooking procedure EXECUTE : true expected true
2026-12-28T04:26:21.3068258Z PASS Backend gated group history EXECUTE : true expected true
2026-12-28T04:26:21.3068870Z PASS Worker raw group chat SELECT : false expected false
2026-12-28T04:26:21.3069406Z PASS Dormant NOLOGIN service roles : 2 expected 2
2026-12-28T04:26:21.3069894Z PASS Starter categories : 9 expected 9
2026-12-28T04:26:21.3070438Z PASS Starter units : 7 expected 7
2026-12-28T04:26:21.3093165Z PASS Starter foods : 18 expected 18
2026-12-28T04:26:21.3093663Z PASS Validated starter recipes : 3 expected 3
2026-12-28T04:26:21.3094198Z PASS No unverified barcode data : 0 expected 0
2026-12-28T04:26:21.3094667Z PASS No unsourced durations : 0 expected 0
2026-12-28T04:26:21.3095136Z PASS No demo/other app accounts : 0 expected 0
2026-12-28T04:26:21.3095582Z PASS No private spaces : 0 expected 0
2026-12-28T04:26:21.3096028Z PASS No private inventory : 0 expected 0
2026-12-28T04:26:21.3716204Z PASS Backend maps distinct verified Auth UUIDs to app users
2026-12-28T04:26:21.3869406Z PASS ensure_profile retry idempotent
2026-12-28T04:26:21.3877842Z PASS One automatic personal space per user
2026-12-28T04:26:21.3891576Z PASS Unmapped auth.users UUID rejected by FK
2026-12-28T04:26:21.4067632Z PASS Household creation yields chat room automatically
2026-12-28T04:26:21.4212920Z PASS Restricted backend role can confirm reviewed intake via authorized transaction and trigger
2026-12-28T04:26:21.4218670Z PASS Backend cannot directly mutate lot balance
2026-12-28T04:26:21.4222557Z PASS Backend cannot elevate account role via generic UPDATE
2026-12-28T04:26:21.4228045Z PASS Backend cannot read raw chat tables
2026-12-28T04:26:21.4233501Z PASS Backend cannot read raw AI history table
2026-12-28T04:26:21.4239804Z PASS Non-admin denied global admin operation
2026-12-28T04:26:21.4278681Z PASS Backend reads chat through actor-gated interface
2026-12-28T04:26:21.4286251Z PASS Gated history denies cross-household actor
2026-12-28T04:26:21.4292225Z PASS Worker cannot read raw chat tables
2026-12-28T04:26:21.4308475Z PASS Worker fan-out returns only eligible recipients, not message content
2026-12-28T04:26:21.4313561Z PASS Anonymous role denied schema/table access
2026-12-28T04:26:21.4317795Z PASS Authenticated browser role denied schema/table access
2026-12-28T04:26:21.4328962Z PASS Auth deletion restricted until explicit retention/anonymization workflow
2026-12-28T04:26:21.4330539Z ALL TEST SUITES PASSED — local PostgreSQL single-session; no live Supabase authentication or multi-session concurrency tested here.
2026-12-28T04:26:22.9966036Z PASS SEC-01A API rejects missing, false and unverified bearer
2026-12-28T04:26:23.1712382Z PASS FR01-01A Profile automatically creates exactly one personal space, separate identities
2026-12-28T04:26:23.2518589Z PASS FR01-02A Create household, invite member/viewer, reject outsider
2026-12-28T04:26:23.3012225Z PASS FR01-03A Personal profile preferences and ordered widgets isolated per user
2026-12-28T04:26:23.3076768Z PASS CAT-01 Catalog and locations match actual SQL seed; mappings scoped
2026-12-28T04:26:23.3233510Z PASS SEC-02A Malformed UUID, field injection, unauthorized writes
2026-12-28T04:26:23.4094382Z PASS FR02-01 Draft multi-line input and no stock update until confirm; amend draft
2026-12-28T04:26:23.4554635Z PASS FR02-05A Idempotent draft and confirmation, conflicting payload rejected
2026-12-28T04:26:23.4640008Z PASS FR02-03A Unknown barcode never guesses expiry, malformed code rejected
2026-12-28T04:26:23.5087398Z PASS FR03-01A Invalid count/mass conversion rejects whole group; no inventory increment
2026-12-28T04:26:23.5387868Z PASS FR03-02A Exact, estimated, actual expired and reference dates separate
2026-12-28T04:26:23.5716621Z PASS FR04-01A Structured new recipe validated; recommendation filters and exact vs estimates
2026-12-28T04:26:23.5922659Z PASS FR04-02A Avoided ingredient excluded, separate preferences per member
2026-12-28T04:26:23.6325400Z PASS FR04-03A Private AI conversation; deterministic recommendation agrees with stock, no write
2026-12-28T04:26:23.6829558Z PASS FR05-01 Create two active meals × 250g; shortage 150g; stock not touched
2026-12-28T04:26:23.7274388Z PASS FR05-02 Confirm actual 220g FEFO; 200+20 consumed, 130 left; retry
2026-12-28T04:26:23.7763981Z PASS FR05-03A Shopping generated from shortage; repeat does not add duplicate; tick only
2026-12-28T04:26:23.8178919Z PASS FR05-03B Confirm purchase once, conflicting same key denied, final stock 250
2026-12-28T04:26:23.8597308Z PASS FR05-04 Insufficient stock rollback; concurrent HTTP confirms of same meal only once
2026-12-28T04:26:23.9007025Z PASS FR03-03 Adjustment prevents negative, expired consume rejects, discard logs
2026-12-28T04:26:23.9260514Z PASS FR07-01 Stats separate mass/count and costs; observer sees same state
2026-12-28T04:26:23.9345560Z PASS FR07-02A Regular user denied global administration
2026-12-28T04:26:23.9606573Z PASS FR06-01A Save personal notification preferences and low stock alert threshold
2026-12-28T04:26:23.9978598Z PASS FR08-01A Text chat, reload, retry same request, role and outside isolation
2026-12-28T04:26:24.0480642Z PASS FR08-02A New member sees no historical messages/pin and old reply denied
2026-12-28T04:26:24.1166746Z PASS FR08-03A Visible reaction, reply, recipe share, pin, read/unread
2026-12-28T04:26:24.1765088Z PASS FR08-02B Revoke membership then rejoin: no access or old history, receive new after rejoin
2026-12-28T04:26:24.1870090Z PASS FR06-02A Push config unavailable does not mutate data; in-app notification reads work
2026-12-28T04:26:24.2168563Z PASS SEC-01B Demo auth cannot attach to a live DB; spoof actor input ignored
2026-12-28T04:26:24.2587270Z PASS SEC-01C Wrong verified email rejects invite token; viewer cannot issue invites; replay rejected
2026-12-28T04:26:24.3287287Z PASS FR08-03B Local image upload, binary auth download, spoof MIME rejected, revoked cutoff inaccessible
2026-12-28T04:26:24.3745540Z PASS SEC-01D Scoped food preference inaccessible after household revocation; custom food not cross-space
2026-12-28T04:26:24.4228830Z PASS FR06-01B Worker generates reminders from real inventory/meal rows; second scan is dedup; member isolation
2026-12-28T04:26:24.4567889Z PASS FR04-03B AI request retry reuses response; changed content with same key rejected
2026-12-28T04:26:24.4701327Z PASS FR05-04B Cooking retry changed actual amount conflicts; zero stock remains zero
2026-12-28T04:26:24.4935526Z PASS FR06-02B Push subscription local record ownership, re-registration, opt-out and SSRF hostname rejection
2026-12-28T04:26:24.5848420Z PASS FR08-04 Chat notification enqueue: active recipient, mute suppresses push, dedup, revoked history hidden
2026-12-28T04:26:24.5930048Z PASS FR03-04 Immutable ledger API: actor, positive/negative movements, reconciliation and cross-space denial
2026-12-28T04:26:24.6442537Z PASS FR01-04 Diners can be active users, duplicates and outsider rollback; reading shows expected participants
2026-12-28T04:26:24.6555149Z PASS FR07-01B Stats group by category, unit, operation, without summing unlike dimensions
2026-12-28T04:26:24.7450658Z PASS FR07-02B Global admin positive CRUD, role isolated from household, audit persisted
2026-12-28T04:26:24.7814822Z PASS SEC-05 Global admin cannot publish private household food or access scoped recipe; ordinary routes denied
2026-12-28T04:26:24.7959731Z PASS FR04-04A Optional AI draft endpoint consent/no key and permission deny; no external call without consent
2026-12-28T04:26:24.8649464Z PASS FR04-04B AI draft mock provider through HTTP: minimal context, no write before confirm, invalid result blocked
2026-12-28T04:26:24.9038886Z PASS FR04-05 Budget API values known FEFO lot fractions and keeps unknown prices distinct
2026-12-28T04:26:24.9499692Z PASS FR08-05 Share open rechecks current cutoff; joined_at changes on rejoin
2026-12-28T04:26:24.9601975Z QA SUMMARY {"PASS":46,"FAIL":0,"BLOCKED":0,"NOT RUN":0}
2026-12-28T04:26:26.9924784Z PASS RT-01 Actual socket handshake rejects invalid token; nonmember subscription denied
2026-12-28T04:26:27.1000127Z PASS RT-02 Member gets refresh, nonmember does not; SQL read includes committed message
2026-12-28T04:26:27.1314812Z PASS RT-03 Revoke membership disconnects channel, no subsequent chat refresh, HTTP denied
2026-12-28T04:26:27.2039846Z PASS RT-04 Reconnect after rejoin uses current interval only; retry deduplicates persisted message
2026-12-28T04:26:27.2556681Z QA REALTIME SUMMARY 4/4
2026-12-28T04:26:31.2540870Z PASS REG-05 live createApp rejects privileged key before /api/config
2026-12-28T04:26:31.3069520Z PASS REG-06 malformed JSON and oversized body are 400/413, no raw body echo
2026-12-28T04:26:31.4210398Z PASS REG-07 invalid token vs genuinely unverified email have correct codes
2026-12-28T04:26:31.4524778Z PASS REG-08 same push registration without ID is idempotent
2026-12-28T04:26:31.4785791Z PASS REG-09 different account cannot hijack or transfer a push endpoint
2026-12-28T04:26:31.5053248Z PASS REG-10 simultaneous worker claims return only one attempt; opt-out blocks
2026-12-28T04:26:31.5105760Z REGRESSION HTTP SUMMARY {"PASS":6,"FAIL":0}
```

## Job 161496521627

```text
2026-12-28T04:26:23.8216968Z PASS second transaction waits on first transaction lock
2026-12-28T04:26:23.8288400Z PASS after first commit, second transaction fails instead of overdraw
2026-12-28T04:26:23.8330315Z PASS stock 130g, one cooked meal, retry no double deduction
```

## Job 161496521887

```text
2026-12-28T04:26:25.5266120Z PASS NATIVE-DRV-01 pg.Pool actual native TLS + least privilege role
2026-12-28T04:26:25.5888988Z PASS NATIVE-DRV-02 real HTTP auth gate calls synthetic Auth verification endpoint, invalid rejected
2026-12-28T04:26:25.6232476Z PASS NATIVE-DRV-03 FK-linked profile and personal space; outsider denied
2026-12-28T04:26:25.6669787Z PASS NATIVE-DRV-04 HTTP intake draft/confirm works via real PostgreSQL driver
2026-12-28T04:26:25.6994355Z PASS NATIVE-DRV-05 close/reopen backend pool preserves persisted data; idempotent retry
2026-12-28T04:26:25.7004289Z PASS NATIVE-DRV-06 worker starts via verified TLS with distinct restricted role
2026-12-28T04:26:25.7151252Z PASS NATIVE-DRV-07 worker writes real native reminder, repeat deduplicates
2026-12-28T04:26:25.7373089Z PASS NATIVE-DRV-08 two concurrent real pg.Pool worker claims acquire just one attempt; no push sent
2026-12-28T04:26:25.7373928Z NATIVE TLS RUNTIME 8/8 PASS (disposable only, synthetic Auth endpoint, not Supabase Auth or cloud connection).
```

## Job 161496522125

```text
2026-12-28T04:26:31.5990207Z PASS UI-01 Desktop 1440×900: login demo, dashboard and responsive width Desktop UI thật; không tràn chiều ngang.
2026-12-28T04:26:32.3682841Z PASS UI-02 Four intake methods visible; create and confirm editable two-lot stock from UI 0g trước xác nhận; hai lô 200g+150g, tồn 350g sau xác nhận.
2026-12-28T04:26:32.4092696Z PASS UI-03 Pantry search/filter: explicit empty result and restore 
2026-12-28T04:26:35.2342804Z PASS UI-04 Read EAN-13 from synthetic barcode photo; label date remains blank ZXing đọc mã 3017620422003; không tự điền hạn trên nhãn hoặc ghi kho.
2026-12-28T04:26:36.3362157Z PASS UI-15 Read explicitly labelled HSD from synthetic photo; require manual apply OCR đọc HSD 31/01/2027; ngày chỉ vào nháp sau nút xác nhận, kho không đổi.
2026-12-28T04:26:37.4343227Z PASS UI-05 Browser OCR engine recognizes synthetic receipt, generates draft suggestions OCR thật đọc hai lượng rõ, tạo dòng gợi ý có thể sửa; không có hạn tự suy đoán, kho giữ nguyên.
2026-12-28T04:26:41.0105707Z PASS UI-06 Browser photo recognition via COCO-SSD Ảnh cà rốt được mô hình thật nhận diện; chỉ gợi ý nhãn, không đoán lượng/hạn.
2026-12-28T04:26:41.9804612Z PASS UI-07 Recipe and meal UI: create structured recipe, schedule, change actual dose, confirm FEFO Lên bữa không đổi kho; gõ lượng dùng 220g rồi xác nhận → còn 130g.
2026-12-28T04:26:42.5167799Z PASS UI-18 Modal retains keyboard focus through parent rerenders and Escape closes Text typed character by character, focus stays in the input, Escape closes.
2026-12-28T04:26:42.9320338Z PASS UI-08 Navigation settings, household creation and real message send/read 
2026-12-28T04:26:43.3801325Z PASS UI-09 Statistics, shopping and AI assistant screens open without runtime error 
2026-12-28T04:26:43.8542419Z PASS UI-19 Assistant closes on household switch and reopens with only that scope Switch closes the overlay; reopened assistant cannot render or reuse prior conversation.
2026-12-28T04:26:44.4807073Z PASS UI-13 Shopping UI checklist grouped, explicit confirm purchase updates inventory Checklist không tự tăng kho; xác nhận 120g mới tăng đúng 120g.
2026-12-28T04:26:44.7495210Z PASS UI-16 Ledger history displayed from actual stock movements Hiện số biến động nhập/xuất và người thực hiện từ ledger SQL thật.
2026-12-28T04:26:46.7216028Z PASS UI-14 Widget reorder and hide state persisted, visible dashboard changes Đổi thứ tự và ẩn widget lưu trong SQL; trang chủ theo bố cục đã lưu; khôi phục thành công.
2026-12-28T04:26:46.9489155Z PASS UI-10 Mobile viewport 390×844: responsive nav, no horizontal overflow, intake button 
2026-12-28T04:26:46.9907543Z PASS UI-11 Production service worker installed; cache excludes API, tokens, chat and stock Manifest/SW thật, cache shell không chứa URL nhạy cảm; offline hiển thị trang dự phòng.
2026-12-28T04:26:48.6168574Z PASS UI-17 Admin UI explicit isolated QA admin: add/edit/deactivate public category and browse tabs Admin test cục bộ tạo/sửa/ẩn danh mục bằng giao diện; dữ liệu SQL phản ánh đúng; mở tab công thức và nguồn.
2026-12-28T04:26:48.6175034Z PASS UI-12 Client JavaScript runtime exception check Không có pageerror trong các thao tác đã chạy.
2026-12-28T04:26:48.6864814Z QA UI SUMMARY {"PASS":19,"FAIL":0,"BLOCKED":0,"NOT RUN":0}
```

## Auth Cloud HTTPS (chạy riêng trên máy thử, không tạo tài khoản)

```
PASS Auth config
PASS Auth health HTTPS
PASS Auth email verification remains enabled
PASS Auth rejects missing bearer token
SKIP Auth email delivery/password reset (requires dedicated mailbox fixture)
SUMMARY PASS=4 FAIL=0 SKIP=1
```

Cloud SQL runtime v1.0 đã PASS trong run 52211490884 và login/secret đã thu hồi. Không chạy lại login trực tiếp v1.0.1 vào Cloud; không cộng kết quả lịch sử vào 197 ca/nhóm hồi quy.

