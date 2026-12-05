---
title: "Rà soát kiến trúc trước khi code: PRD, UX, architecture, epics"
reviewer: Winston (bmad-agent-architect)
date: 2026-12-03
scope:
  - docs/planning/PRD.md
  - docs/planning/ux-design.md
  - docs/planning/architecture.md
  - docs/planning/epics.md
  - AGENTS.md (đối chiếu quy tắc)
status: đã áp dụng toàn bộ (2026-12-05), xem dòng Trạng thái
---

# Rà soát kiến trúc trước khi code

> **Trạng thái (2026-12-03):** Đã sửa vào `docs/planning/`, `AGENTS.md`, `CLAUDE.md`: 1.1–1.9, 1.10 (chỉ phần chuẩn `daysLeft ≤ warnDays` và "`warn_days` ngày"), 1.11, 1.12, 1.14, 2.1–2.3, 2.6–2.8, 2.10–2.18, 3.1–3.12. Chờ PM chốt: 1.10 (khách dùng thử có tính "sắp hết hạn" không), 1.13, 2.4, 2.5, 2.9, 3.13.

> **Trạng thái (2026-12-05):** PM đã chốt và đã sửa vào `docs/planning/`, `AGENTS.md`: 1.10 (khách dùng thử tính vào "sắp hết hạn" ở mọi nơi, vẫn được đếm ở "Dùng thử"), 1.13 (`maxDevices = max(hiện tại, gói)`), 2.4 (theo đề xuất), 2.5 (theo đề xuất), 2.9 (doanh thu, doanh số, hoa hồng theo **người xác nhận thu tiền**, Admin xác nhận thay thì theo người tạo đơn; chốt vào `Order.creditedToId`; khác đề xuất "người tạo đơn"), 3.13 (chấp nhận). Không còn mục chờ PM.

Mức độ: **Cao** = sẽ gây lỗi dữ liệu, lỗ hổng hoặc chặn story nền móng nếu code theo tài liệu hiện tại · **TB** = gây làm lại hoặc hiểu sai giữa các story · **Thấp** = nên làm rõ, không chặn.

Để duyệt, trả lời theo số mục, ví dụ: "Sửa các mục 1.1, 1.3, 2.1 theo đề xuất".

## 1. Mâu thuẫn giữa các tài liệu

**1.1 [Cao] Kiểu cột thời gian không phải `timestamptz`.**
AGENTS.md quy tắc 5 và PRD NFR-04 yêu cầu lưu `timestamptz`. architecture.md mục 5 khai báo mọi `DateTime` không có `@db.Timestamptz`, nên Prisma tạo `timestamp(3)` không múi giờ. Khi đó SQL ở architecture.md mục 10 (`"paidAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'`, `"expiresAt" AT TIME ZONE …`) hiểu sai giá trị là giờ VN, làm lệch nhóm theo ngày của doanh thu và lịch hết hạn.
Đề xuất: thêm `@db.Timestamptz(3)` cho mọi trường `DateTime` (trừ `UsageDaily.date @db.Date`) ở mục 5, ghi chú ở Story 1.2 TCCN 1, thêm unit test SQL ở Story 6.3 TCCN 4.

**1.2 [TB] Quy tắc "SQL thô chỉ cho thống kê" mâu thuẫn với các thao tác bắt buộc dùng SQL thô.**
AGENTS.md › Quy ước code cấm SQL thô ngoài thống kê. architecture.md mục 6.4 cần `SELECT … FOR UPDATE`, `UPDATE "DiscountCode" … WHERE usedCount < maxUses`, `UPDATE Counter … RETURNING`; mục 9 cần `pg_try_advisory_lock`; mục 5 cần `nextval('customer_code_seq')`. Agent có thể né SQL thô và viết logic có race condition.
Đề xuất: sửa AGENTS.md thành "SQL thô chỉ dùng cho thống kê, khóa dòng, cập nhật nguyên tử, sequence và advisory lock; luôn `$queryRaw`/`$executeRaw` có tham số".

**1.3 [TB] Luồng tài khoản bị khóa hoặc bị xóa trên phần mềm.**
epics.md Story 2.5 TCCN 3 và TCCN 5 kết thúc mọi phiên khi khóa hoặc xóa, nên architecture.md mục 7.4 trả `401 ACCOUNT_LOCKED`. Gate ở mục 8.3 gặp 401 thì `clearLocal()` và về màn hình Đăng nhập. Như vậy envelope `LOCKED` (epics.md Story 3.3 TCCN 2, architecture.md mục 8.1) không bao giờ tới phần mềm đang chạy, và màn hình "Bị khóa" (ux-design.md mục 4.1, 4.5; PRD FR-25 "hiện lý do") chỉ hiện sau khi đăng nhập lại.
Đề xuất (chọn một): (a) khóa/xóa không kết thúc phiên, check trả envelope `LOCKED` / `DELETED` có `reason` để vào thẳng màn hình 4.5; hoặc (b) giữ 401 nhưng gate 8.3 với `ACCOUNT_LOCKED` hiện màn hình Bị khóa kèm lý do thay vì màn hình Đăng nhập. Tôi nghiêng về (a) vì đúng với UX 4.1 và FR-25.

**1.4 [TB] Bộ mã trạng thái license không thống nhất.**
PRD mục 5.7 liệt kê `LOCKED`, `DELETED`… nhưng thiếu `SESSION_ACTIVE_ELSEWHERE` (architecture.md 7.3 bước 5; epics.md 3.2 TCCN 3), `ACCOUNT_LOCKED`, `ACCOUNT_DELETED`, `PASSWORD_RESET` (architecture.md 7.4; epics.md 3.3 TCCN 4). `LOCKED` và `ACCOUNT_LOCKED`, `DELETED` và `ACCOUNT_DELETED` cùng nghĩa nhưng hai tên. ux-design.md mục 4.2 thiếu thông điệp cho các mã này.
Đề xuất: lập một bảng mã duy nhất (mã · HTTP · có envelope không · thông điệp tiếng Việt) ở architecture.md mục 8 (sẽ chép sang `client-sdk/PROTOCOL.md`), PRD 5.7 trỏ về đó, bổ sung thông điệp ở ux-design.md 4.2.

**1.5 [TB] Định dạng lỗi của Client API khác chuẩn chung.**
AGENTS.md quy tắc 10 và architecture.md mục 7 chuẩn hóa `{ error: { code, message, details } }`. architecture.md mục 7.2 viết `403 { code, envelope? }`, mục 7.4 viết `401 { code, reason }`. AGENTS.md quy tắc 8 nói login "trừ lỗi xác thực" luôn trả envelope ký, nhưng 7.2 để envelope là tùy chọn.
Đề xuất: Client API cũng dùng `{ error: { code, message, details: { reason?, devices?, envelope? } } }`; ghi rõ mã nào bắt buộc có envelope ký (LOCKED, DELETED, DEVICE_LIMIT, TRIAL_USED_ON_DEVICE).

**1.6 [TB] Cron đóng phiên sau 24 giờ phá "Ghi nhớ đăng nhập".**
architecture.md mục 9 đóng `ClientSession` không có heartbeat quá 24 giờ, và `SessionEndReason` (mục 5) không có giá trị cho trường hợp này. Kết quả: khách tắt app qua cuối tuần phải đăng nhập lại, trái với PRD FR-80 và ux-design.md 4.1 ("Có token phiên đã lưu? → check").
Đề xuất: cron chỉ đánh dấu phiên "không online" (dùng `lastHeartbeatAt` cho thống kê), không kết thúc phiên; hoặc kéo dài ngưỡng (ví dụ 30 ngày) và thêm `IDLE_TIMEOUT` vào enum.

**1.7 [TB] Xóa mềm và ràng buộc unique.**
architecture.md mục 5 đặt `@unique` trên `Customer.username`, `AdminUser.username`, `DiscountCode.code`. epics.md Story 7.1 TCCN 2 dự kiến username của khách đã xóa có thể bị khách khác dùng (khôi phục thì `409 USERNAME_TAKEN`), điều mà ràng buộc hiện tại không cho phép.
Đề xuất: chốt một trong hai: (a) username/mã đã xóa mềm vẫn bị giữ (bỏ ca 409 ở 7.1); hoặc (b) dùng unique index một phần `WHERE "deletedAt" IS NULL` bằng migration SQL ở Story 1.2. Tôi nghiêng về (b).

**1.8 [TB] Khóa đăng nhập admin theo user hay theo username + IP.**
PRD FR-05 và epics.md Story 1.4 TCCN 3 khóa theo username + IP. architecture.md mục 5 (`AdminUser.failedLoginCount`, `lockedUntil`) và mục 11 khóa theo user, nên bất kỳ ai cũng có thể khóa tài khoản Admin từ IP bất kỳ.
Đề xuất: bỏ hai cột khỏi `AdminUser`, đếm theo khóa `username + IP` (bảng `LoginAttempt` hoặc bộ đếm của throttler).

**1.9 [TB] Quên mật khẩu cần email nhưng nhân viên không có ô email.**
PRD FR-04 và epics.md Story 1.7 TCCN 1 gửi link qua email. PRD FR-10 và ux-design.md 3.12 (form Nhân viên) không có trường email, dù schema có `AdminUser.email`.
Đề xuất: thêm Email (tùy chọn) vào FR-10, ux-design.md 3.12, Story 1.10; thêm `SEED_ADMIN_EMAIL` tùy chọn.

**1.10 [TB] Định nghĩa "sắp hết hạn" lệch nhau.**
PRD FR-23 dùng `expires_at - now ≤ warn_days` (theo khoảng thời gian). architecture.md 6.2 dùng `daysLeft ≤ warnDays` (theo ngày lịch), lệch tới khoảng 24 giờ. architecture.md 6.2 ưu tiên `TRIAL` trước `EXPIRING_SOON`, nhưng cron ở mục 9 vẫn gửi `EXPIRING_SOON` cho khách dùng thử, nên số trong hộp thoại (FR-93) và thẻ lọc "Sắp hết hạn" (FR-22) có thể khác nhau. PRD FR-93, FR-100, FR-105 và ux-design.md 3.1, 3.2, 3.9 ghi cứng "2 ngày" trong khi `warn_days` cấu hình được (FR-132).
Đề xuất: lấy `daysLeft ≤ warnDays` theo ngày lịch VN làm chuẩn và sửa FR-23 cho khớp; quyết định khách dùng thử có tính vào "sắp hết hạn" ở mọi nơi hay không; đổi "2 ngày" thành "`warn_days` ngày (mặc định 2)".

**1.11 [TB] Thông báo `ORDER_PENDING_LONG` có thể tới nhân viên không còn phụ trách khách.**
PRD FR-94 và architecture.md mục 9 gửi cho người tạo đơn. Sau khi chuyển người phụ trách (FR-13), người tạo không còn phạm vi với khách, trái PRD FR-91 và epics.md Story 5.1 TCCN 4. Bấm vào thông báo sẽ gặp 404.
Đề xuất: gửi cho người phụ trách hiện tại (`customer.ownerId`) và mọi Admin, dedupe theo `orderId`.

**1.12 [TB] Thứ tự story phụ thuộc story làm sau.**
- epics.md Story 1.8 TCCN 3 (`audit-logs?format=xlsx`) cần `ExportService` của Story 6.1, trong khi 6.1 TCCN 3 đã nhận "Nhật ký".
- architecture.md 6.4 bước 9 (Story 2.9) tạo `ORDER_COMPLETED_BY_STAFF`, nhưng module thông báo là Story 5.1.
- epics.md Story 5.3 TCCN 2 mở trang Lịch hết hạn, trang này thuộc Story 6.4.
- epics.md › Tổng quan ghi Epic 7 phụ thuộc Epic 1–6, nhưng thứ tự đã chốt làm 7 trước 4. Story 7.4 cần client 4.1, và bảng truy vết PRD mục 7 (A1, A2, D4–D7) cần Story 4.2–4.6.
- Story 1.10 TCCN 4 (số đơn, doanh thu tháng) chạy trước khi có đơn (Epic 2). Story 1.9 TCCN 3 (`GET /banks`) dùng `banks.json` của module vietqr (Story 2.8).
Đề xuất: bỏ TCCN 3 khỏi 1.8 (để 6.1 làm); 2.9 chỉ ghi bản ghi `Notification` trực tiếp (bảng đã có từ 1.2), 5.1 bổ sung phát realtime; 5.3 TCCN 2 tạm mở Danh sách khách với bộ lọc tương ứng, 6.4 đổi đích; tách 7.4 thành "nghiệm thu không gồm màn hình phần mềm" và phần còn lại làm sau Epic 4; 1.10 TCCN 4 test bằng dữ liệu seed; chuyển `banks.json` sang Story 1.9.

**1.13 [TB] Renewal ghi đè số máy tối đa.**
PRD FR-20 cho nhập và sửa `max_devices` riêng từng khách. architecture.md 6.4 bước 6 ghi đè `maxDevices = plan.maxDevices` ở mỗi lần xác nhận, làm mất giá trị đã chỉnh tay.
Đề xuất: chỉ đặt `maxDevices` theo gói ở đơn `NEW`, hoặc chỉ khi giá trị của gói lớn hơn giá trị hiện tại. Cần PM chốt.

**1.14 [Thấp] Lặt vặt.**
architecture.md 7.1 ghi `POST/PATCH/DELETE /plans/:id` (POST không có `:id`). epics.md Story 1.5 TCCN 4 dẫn "UX 1.2" nhưng ux-design.md mục 1 không có tiểu mục 1.2 (ý là nguyên tắc số 2). `PUT /settings/app` (Story 3.4) trùng với `PUT /settings/:group` nhóm `app` (Story 1.9). `FINGERPRINT_SALT_NOTE` trong `.env.example` (architecture.md mục 12) không phải biến thật. ux-design.md 3.4 ghi cứng "Dùng thử 3 ngày" trong khi `trial_days` cấu hình được.
Đề xuất: sửa chữ; để nhóm `app` chỉ do Story 3.4 xử lý.

## 2. Chỗ còn thiếu để code được

**2.1 [Cao] Không có story nào làm tab "Nhật ký" trong chi tiết khách.**
PRD FR-24 và mục 3 (nhân viên xem nhật ký trong trang khách của mình), architecture.md 7.1 có `GET /customers/:id/audit`, nhưng bảng phủ ở epics.md (FR-24 → 2.5, 2.12, 3.7, 6.5, 6.6) bỏ sót tab này.
Đề xuất: thêm vào Story 1.8 (sau khi có 2.2 thì áp phạm vi) hoặc thêm TCCN vào Story 2.5.

**2.2 [TB] Logo công ty.**
PRD FR-130 cần logo cho phiếu thu và màn hình hết hạn; architecture.md mục 5 có `company.logoKey`, nhưng không có endpoint upload (mục 7.1), Story 1.9 không nhắc, `/renewal-info` và `/meta` (mục 7.2) không trả logo.
Đề xuất: thêm `POST /settings/company/logo` (dùng `FileStorage`, PNG/JPEG ≤ 1 MB) vào Story 1.9; trả `logoUrl` ở `/meta`.

**2.3 [TB] Void chưa nói rõ trạng thái khách sau khi hủy.**
architecture.md 6.4 `void` chỉ khôi phục `expiresAt` và `usedCount`. Chưa nói `isTrial` (đơn chuyển từ dùng thử sang trả phí), `currentPlanId`, `maxDevices`, `firstActivatedAt`, `receiptNo` (PRD FR-48; epics.md Story 2.11 TCCN 2).
Đề xuất: lưu ảnh chụp các trường đó trong đơn lúc xác nhận (`prevState Json`) và khôi phục nguyên trạng khi void.

**2.4 [TB] Đặt hạn tùy chỉnh chưa rõ ngữ nghĩa.**
PRD FR-47 và epics.md Story 2.11 TCCN 1: nhập ngày hay ngày giờ? Có chuẩn hóa về 23:59:59 giờ VN không (AGENTS.md quy tắc 3, 5)? Có cho ngày trong quá khứ không? Áp lên khách chưa kích hoạt thì có đặt `firstActivatedAt`, bỏ `isTrial` không?
Đề xuất: nhập ngày, chuẩn hóa 23:59:59 giờ VN, cho phép quá khứ (để khóa ngay), không đụng `firstActivatedAt` và `isTrial`. Cần PM chốt.

**2.5 [TB] Mã giảm giá thay đổi giữa lúc tạo đơn và lúc xác nhận.**
architecture.md 6.4 bước 4 ghi "còn hiệu lực, còn lượt" nhưng SQL chỉ kiểm tra lượt. Chưa có quy tắc khi mã hết hạn hoặc bị tắt sau khi QR với số tiền đã giảm đã gửi cho khách. Mã giới hạn theo gói áp lên đơn tự nhập thời hạn (`planId = null`, epics.md Story 2.6 TCCN 2) cũng chưa có quy tắc.
Đề xuất: hiệu lực (ngày, bật/tắt, gói) chốt tại lúc tạo đơn; lúc xác nhận chỉ kiểm tra lượt. Mã có giới hạn gói thì không áp cho đơn tự nhập. Cần PM chốt.

**2.6 [TB] `MUST_CHANGE_PASSWORD` trên `/license/check`.**
epics.md Story 3.2 TCCN 6 trả `403 MUST_CHANGE_PASSWORD` cho mọi endpoint client khác, kể cả check. Gate ở architecture.md 8.3 chỉ xử lý 401 và các trạng thái envelope (mục 8.1 không có trạng thái này). App mở lại trước khi đổi mật khẩu sẽ rơi vào nhánh không định nghĩa.
Đề xuất: thêm nhánh `403 MUST_CHANGE_PASSWORD → màn hình đổi mật khẩu bắt buộc (UX 4.8)` vào 8.3.

**2.7 [TB] Dấu vân tay thiết bị: server có băm lại không.**
architecture.md 7.2 nhận `fingerprint` trong body và `X-Device-Fingerprint` trong header; mục 8.4 nói client gửi `sha256(appSalt + rawId)`; schema lưu `fingerprintHash`; mục 8.3 so `p.fingerprint` với giá trị cục bộ.
Đề xuất: server lưu đúng chuỗi client gửi (đã là hash), không băm lại; envelope trả lại chính chuỗi đó; kiểm tra định dạng hex 64 ký tự.

**2.8 [TB] Đường dẫn Socket.IO.**
architecture.md 7.1 ghi "WebSocket `/ws` (Socket.IO)", mục 4 và 12 proxy `/ws`. Socket.IO mặc định dùng path `/socket.io`; nếu hiện thực `/ws` như namespace thì proxy không bắt được.
Đề xuất: ghi rõ `path: '/ws'` ở cả gateway và `socket.io-client`, namespace mặc định.

**2.9 [TB] Phân bổ doanh thu khi chuyển người phụ trách.**
architecture.md mục 10 lọc doanh thu theo `c."ownerId"`, còn hoa hồng theo `o."createdById"`. PRD FR-12 (doanh thu tháng của nhân viên), FR-100 (top 5 nhân viên) và FR-104 ("theo nhân viên") không nói theo ai. Sau FR-13 các trang sẽ cho số khác nhau.
Đề xuất: doanh thu và doanh số "theo nhân viên" đều tính theo người tạo đơn (khớp FR-106); phạm vi xem của nhân viên vẫn theo người phụ trách. Cần PM chốt (gắn với câu hỏi mở số 3).

**2.10 [TB] Hoa hồng: tỉ lệ lịch sử và cách làm tròn.**
epics.md Story 6.8 TCCN 1 lấy tỉ lệ hiện tại, nên đổi tỉ lệ sẽ làm thay đổi hoa hồng các tháng cũ. Cách làm tròn ("tới đồng": làm tròn thường hay làm tròn xuống) chưa chốt; `commissionRate` là `Decimal`, phải tính bằng Decimal, không dùng float (AGENTS.md quy tắc 6).
Đề xuất: lưu `commissionRate` vào `Order` lúc xác nhận; làm tròn xuống tới đồng; tính bằng `Prisma.Decimal`.

**2.11 [TB] Phạm vi cho thùng rác.**
architecture.md 6.3 `customerWhere` luôn có `deletedAt: null`, nên không tìm được khách đã xóa để nhân viên khôi phục (epics.md Story 7.1 TCCN 1, 2).
Đề xuất: thêm `customerWhere(user, extra, { includeDeleted: true })` vào `CustomerScopeService` ngay từ Story 2.2.

**2.12 [TB] Đăng nhập phần mềm ghi dữ liệu trước khi có thể bị từ chối.**
architecture.md 7.3 bước 3–4 tạo hoặc khôi phục thiết bị và ghi `TrialDeviceUsage` trước bước 5 (`REJECT_NEW` có thể từ chối), nên thiết bị chiếm suất dù đăng nhập thất bại. Tài liệu chưa nói chạy trong transaction.
Đề xuất: kiểm tra hết (bước 1–5) rồi mới ghi, toàn bộ trong một transaction, khóa dòng khách.

**2.13 [TB] `pnpm test` có gồm e2e không.**
AGENTS.md › Kiểm thử tách `pnpm --filter api test:e2e`; cổng hoàn thành story (CLAUDE.md, epics.md DoD) chỉ ghi `pnpm lint && pnpm typecheck && pnpm test`. Nhiều tiêu chí cốt lõi (ma trận phạm vi, xác nhận song song) chỉ chứng minh được bằng e2e.
Đề xuất: cổng hoàn thành story gồm cả `pnpm --filter api test:e2e` khi story có endpoint; ghi yêu cầu Docker đang chạy `postgres-test`.

**2.14 [Thấp] Cửa sổ "đã hết hạn" trong hộp thoại đăng nhập.**
PRD FR-93, architecture.md mục 9 và epics.md Story 5.3 TCCN 1 không định nghĩa khoảng thời gian (cron dùng 7 ngày).
Đề xuất: dùng cùng điều kiện với cron (hết hạn trong 7 ngày qua, chưa gia hạn).

**2.15 [Thấp] Mã hóa cấu hình SMTP.**
architecture.md mục 5 nói mật khẩu SMTP mã hóa bằng `SETTINGS_ENC_KEY` nhưng không nêu thuật toán.
Đề xuất: AES-256-GCM, IV 12 byte ngẫu nhiên, lưu `iv:tag:ciphertext` base64.

**2.16 [Thấp] Số phiếu thu theo tháng nào.**
architecture.md 6.4 bước 7 dùng khóa `receipt:YYYYMM` nhưng không nói tháng theo giờ VN hay UTC, theo `paidAt` hay thời điểm xác nhận (PRD FR-52).
Đề xuất: tháng theo giờ VN của thời điểm xác nhận.

**2.17 [Thấp] UX thiếu màn hình hoặc trạng thái.**
ux-design.md chưa có: trang `/reset-password` (Story 1.7), trang Tất cả thông báo (Story 5.3 TCCN 3), nội dung màn hình 4.5 cho `PENDING_PAYMENT` (chưa từng kích hoạt nên không có "Hết hạn lúc…"), gợi ý nhẹ khi `update.available` (Story 4.6 TCCN 1), thông điệp cho các mã ở mục 1.4.
Đề xuất: bổ sung ngắn vào ux-design.md 3.1, 3.11, 4.2, 4.5, 4.6.

**2.18 [Thấp] Nhân viên bị tắt vẫn giữ kết nối WebSocket.**
PRD FR-06 (phiên đang mở bị vô hiệu ngay); architecture.md mục 11 chỉ chặn ở HTTP guard.
Đề xuất: khi tắt hoặc xóa nhân viên thì ngắt socket trong phòng `user:{id}` (Story 1.10, sau khi có 5.2).

## 3. Rủi ro kỹ thuật

**3.1 [Cao] Rate limit sau reverse proxy.**
architecture.md mục 11 giới hạn 300 request/phút/IP. Mục 12 đặt API sau Caddy. Nếu không bật `trust proxy` và không lấy IP từ `X-Forwarded-For`, mọi request mang IP của Caddy: toàn hệ thống bị giới hạn chung 300 request/phút (dưới mức 50 request/giây của PRD NFR-02), và khóa đăng nhập theo username + IP mất tác dụng.
Giảm thiểu: ghi vào architecture.md mục 11 và Story 1.3/7.2: `app.set('trust proxy', 1)`, tracker của throttler dùng `req.ips[0]`, có test.

**3.2 [Cao] Cache dashboard có thể lộ dữ liệu giữa nhân viên.**
architecture.md mục 10 cache 60 giây "theo khóa (role, staffId)", còn mục 7.1 nói `staffId` bị bỏ qua với STAFF. Hiện thực đúng theo chữ sẽ cho mọi nhân viên dùng chung một mục cache `(STAFF, null)`, tức nhân viên B thấy số liệu của A.
Giảm thiểu: khóa cache là `ADMIN:{staffId|all}` hoặc `STAFF:{user.id}`; thêm dòng ma trận phạm vi cho dashboard (Story 6.2).

**3.3 [Cao] Định dạng module (CJS/ESM) trong monorepo.**
NestJS mặc định CommonJS; Prisma 7 với generator `prisma-client` (architecture.md mục 5) sinh mã TypeScript/ESM; `packages/shared` phải dùng được cả từ Vite (ESM) lẫn Nest. Đây là chỗ hay vỡ nhất ở Story 1.1 và 1.2.
Giảm thiểu: chốt ngay ở Story 1.1 (ví dụ `packages/shared` build kép hoặc chỉ dùng qua TS path + bundler, cấu hình `moduleFormat` của Prisma), ghi vào Dev Notes và architecture.md mục 3.

**3.4 [TB] Phiên bản thư viện không được chốt trong tài liệu.**
architecture.md mục 3 dặn dùng "bản ổn định mới nhất". Mã mẫu trong tài liệu gắn với API cụ thể (Prisma 7 adapter, `nestjs-zod` với Zod 4, Ant Design với React 19, Luxon). Các agent ở các story khác nhau có thể cài các major version khác nhau.
Giảm thiểu: Story 1.1 chốt version trong `package.json` và ghi bảng version vào architecture.md mục 3.

**3.5 [TB] Xoay vòng refresh token khi mở nhiều tab.**
Access token giữ trong bộ nhớ (ADR-6), nên mỗi tab hoặc mỗi lần tải lại trang đều gọi refresh. Hai tab refresh gần như cùng lúc sẽ bị coi là dùng lại token, thu hồi cả họ, và người dùng bị đăng xuất (architecture.md mục 11; epics.md Story 1.4 TCCN 2, Story 1.5 TCCN 2).
Giảm thiểu: cho phép dùng lại token vừa xoay trong cửa sổ ngắn (ví dụ 10 giây) hoặc đồng bộ giữa các tab bằng `BroadcastChannel`; có test.

**3.6 [TB] E2E dùng chung một PostgreSQL.**
AGENTS.md › Kiểm thử reset DB giữa các file test, nhưng Jest chạy song song theo worker nên các file sẽ giẫm dữ liệu của nhau.
Giảm thiểu: `--runInBand` cho e2e, hoặc mỗi worker một schema hay database riêng. Chốt ở Story 1.1 hoặc 2.2.

**3.7 [TB] Thứ tự khóa dòng và deadlock.**
`confirm` khóa Order rồi Customer (architecture.md 6.4). `void`, `setExpiry`, `transfer-owner`, khóa khách chưa quy định thứ tự khóa.
Giảm thiểu: quy ước luôn khóa Customer trước, Order sau (hoặc ngược lại) ở mọi thao tác; ghi vào architecture.md 6.4.

**3.8 [TB] Sao lưu chưa gồm ảnh biên lai và khóa ký.**
architecture.md mục 12 và Story 7.3 chỉ `pg_dump`. Mất volume `uploads` thì mất chứng từ. Mất khóa Ed25519 (mục 8.2) thì mọi bản phần mềm đã phát hành không xác minh được license mới, phải phát hành lại app.
Giảm thiểu: sao lưu `uploads` cùng lịch; quy trình cất giữ khóa bí mật ngoại tuyến trong `docs/VAN-HANH.md`; nhúng sẵn khóa dự phòng (`k2`) vào app.

**3.9 [Thấp] Cộng phút sử dụng sai sau khi mở lại app.**
`check` không cập nhật `lastHeartbeatAt` (architecture.md 7.4), nên heartbeat đầu tiên sau khi mở lại app tính `delta` từ lần cuối của phiên trước (bị chặn ở 2 × interval), cộng dư tới 5 phút mỗi lần mở app.
Giảm thiểu: `check` đặt lại `lastHeartbeatAt = now` mà không cộng phút.

**3.10 [Thấp] Trạng thái nằm trong bộ nhớ của một instance.**
Throttler, cache dashboard, cache guard, Socket.IO (ADR-10) đều nằm trong bộ nhớ. Ổn ở quy mô hiện tại nhưng chặn việc chạy nhiều instance.
Giảm thiểu: ghi rõ giả định một instance ở architecture.md mục 1.

**3.11 [Thấp] File ảnh biên lai mồ côi.**
Ảnh được ghi ra đĩa ngoài transaction (architecture.md 6.4, ADR-12). Transaction lỗi thì file còn lại.
Giảm thiểu: ghi file trước, rollback thì xóa; hoặc cron dọn file không có đơn tham chiếu.

**3.12 [Thấp] Hai bản `computeNewExpiry`.**
epics.md Story 2.1 TCCN 3 yêu cầu bản dayjs ở frontend, trong khi `POST /orders/quote` (Story 2.7 TCCN 1) đã trả `newExpiresAt`. Hai bản có thể lệch nhau.
Giảm thiểu: frontend hiển thị theo `quote`; giữ bản dayjs chỉ khi cần hiện tức thì, và dùng chung bộ test vector.

**3.13 [Thấp] Gia hạn theo tháng trôi ngày.**
Đúng PRD FR-46: 31/01 + 1 tháng = 28/02, rồi + 1 tháng = 28/03, nên khách mua từ ngày 31 sẽ bị lùi ngày vĩnh viễn. Đây là hệ quả nghiệp vụ, không phải lỗi code.
Giảm thiểu: PM xác nhận chấp nhận.
