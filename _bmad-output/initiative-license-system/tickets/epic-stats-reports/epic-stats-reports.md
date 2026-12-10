---
type: epic
title: "Thống kê & báo cáo"
parent: initiative-license-system
covers: [R6]
sources:
  - docs/planning/epics.md
companions:
  - docs/planning/PRD.md
  - docs/planning/architecture.md
  - docs/planning/ux-design.md
refined: true
risk: high
---

# Thống kê & báo cáo

## Description

Epic 6 của `docs/planning/epics.md` (Story 6.1–6.8), lấy nguyên. Tên, ranh giới và tiêu chí chấp nhận của từng story nằm ở epics.md và không được viết lại ở đây; mỗi dòng Requirements chỉ trỏ về story tương ứng. Khi khác biệt thì epics.md thắng.

## Outcome

Admin và nhân viên xem dashboard, doanh thu, sử dụng, đăng nhập, số liệu theo tài khoản, lịch hết hạn, hoa hồng trong phạm vi của mình và xuất Excel (epics.md › Tổng quan); Admin xem được doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm từ dashboard (product-brief mục 6).

## Requirements

- R1 (parent R6; epics.md › Story 6.1; FR-28, 53, FR-121 phần xuất Excel, C9; architecture 3, 7): `ExportService` ghi Excel theo stream bằng `exceljs`, tên file theo ngày giờ VN, cột tiền `#,##0`, ngày giờ VN; `format=xlsx` cùng bộ lọc và phạm vi, tối đa 50.000 dòng, vượt thì `413 EXPORT_TOO_LARGE`; nút Xuất Excel ở trang Khách, Đơn, Nhật ký. Đạt khi Story 6.1 đạt tiêu chí chấp nhận.
- R2 (parent R6; epics.md › Story 6.2; FR-100, D8; architecture 10): Dashboard đủ thẻ số, biểu đồ, hai danh sách nhanh trong phạm vi; cache 60 giây theo khóa vai trò và không lộ số giữa nhân viên; Admin chọn nhân viên, nhân viên không thấy top 5; doanh thu, số đơn, top 5 theo `creditedToId`, thẻ về khách theo người phụ trách; thẻ Sắp hết hạn, Đã hết hạn mở Lịch hết hạn. Đạt khi Story 6.2 đạt tiêu chí chấp nhận.
- R3 (parent R6; epics.md › Story 6.3; FR-104, 107, A9; architecture 10): Doanh thu và số lượng bán theo ngày / tháng / năm giờ VN, theo gói, theo người được tính doanh số; đơn `VOIDED` không tính; `DateRangeFilter` dùng chung với sáu mốc FR-107; trang UX 3.10 và Xuất Excel; test SQL thật với `TZ=UTC` ở ranh giới 00:00 giờ VN. Đạt khi Story 6.3 đạt tiêu chí chấp nhận.
- R4 (parent R6; epics.md › Story 6.4; FR-105, A9, FR-93 phần đích Lịch hết hạn): Lịch tháng số khách hết hạn mỗi ngày và danh sách theo tab (hôm nay, `warn`, 7 ngày, 30 ngày, đã hết hạn) có phân trang, nút Gia hạn mỗi dòng, Xuất Excel; [Xem danh sách] của hộp thoại tóm tắt (Story 5.3) mở trang này đúng tab. Đạt khi Story 6.4 đạt tiêu chí chấp nhận.
- R5 (parent R6; epics.md › Story 6.5; FR-101, A9, FR-24 tab Sử dụng): Thống kê sử dụng (DAU, tổng phút theo ngày / tháng, trung bình mỗi phiên, top 20 khách, phân bố phiên bản và hệ điều hành), `GET /customers/:id/usage` và tab Sử dụng, trang UX 3.10. Đạt khi Story 6.5 đạt tiêu chí chấp nhận.
- R6 (parent R6; epics.md › Story 6.6; FR-102, A9, FR-24 tab Lịch sử đăng nhập): Thống kê đăng nhập theo ngày và bảng chi tiết có lọc, phân trang, Xuất Excel; tab Lịch sử đăng nhập; lượt không xác định được khách chỉ Admin thấy. Đạt khi Story 6.6 đạt tiêu chí chấp nhận.
- R7 (parent R6; epics.md › Story 6.7; FR-103, A9; NFR-02): Mỗi khách một dòng với bảy chỉ số FR-103, sắp xếp mọi cột, phân trang, Xuất Excel; truy vấn dùng tổng hợp có sẵn, dưới 1 giây với 50.000 khách, kiểm tra bằng `EXPLAIN`. Đạt khi Story 6.7 đạt tiêu chí chấp nhận.
- R8 (parent R6; epics.md › Story 6.8; FR-106, C8; architecture 10): Doanh số và hoa hồng nhóm theo `creditedToId`, tỉ lệ lấy `Order.commissionRate` đã chốt, tiền hoa hồng tính bằng Decimal / `numeric` làm tròn xuống, có dòng tổng; nhân viên chỉ thấy dòng của mình, Admin thấy cả dòng Admin; trang UX 3.10, Xuất Excel. Đạt khi Story 6.8 đạt tiêu chí chấp nhận.

## Constraints

- C1 (parent C1; AGENTS.md quy tắc 1; PRD mục 3, 5.10; architecture 6.3, 7.1, 10): số liệu về khách (số khách, trạng thái, lịch hết hạn, sử dụng, đăng nhập, theo tài khoản) qua `CustomerScopeService`, theo người phụ trách hiện tại; doanh thu, số đơn, khách mới, lượt gia hạn, hoa hồng gắn nhân viên lọc theo `creditedToId` và chỉ trả số tổng hợp; `staffId` bị bỏ qua với STAFF; ngoài phạm vi 404; mỗi endpoint mới, kể cả biến thể `format=xlsx`, thêm dòng vào ma trận phạm vi.
- C2 (parent C2; architecture 6.2): không lưu cột trạng thái; số "sắp hết hạn", "đã hết hạn", "dùng thử"… dùng `customerStatusWhere`, cùng điều kiện với danh sách khách (Story 2.4), khách thử tính vào sắp hết hạn.
- C3 (parent C5; PRD NFR-04; architecture 5, 10): DB lưu UTC; nhóm theo ngày / tháng / năm giờ VN (`AT TIME ZONE 'Asia/Ho_Chi_Minh'`; `UsageDaily.date` đã là ngày VN); `from` / `to` là ngày VN tính cả hai đầu; test đúng với `TZ=UTC`.
- C4 (parent C6; PRD NFR-05; architecture 10): tiền là số nguyên VND, tổng từ SQL đổi sang `number` an toàn, hiển thị bằng `formatVnd()` / `Money`; hoa hồng tính bằng `numeric` hoặc `Prisma.Decimal`, làm tròn xuống tới đồng, không dùng float.
- C5 (parent C10, C11; AGENTS.md › Quy ước code; architecture 3, 7): SQL thô chỉ cho thống kê, luôn `$queryRaw` có tham số, không nối chuỗi; lỗi theo định dạng chuẩn, mã mới (ví dụ `EXPORT_TOO_LARGE`) thêm vào `packages/shared`; `exceljs` và Recharts có trong architecture mục 3, ghim phiên bản và thêm dòng bảng phiên bản; thư viện khác ghi lý do vào Dev Notes.
- C6 (architecture 7): mọi endpoint danh sách / thống kê của epic nhận `format=xlsx` với cùng bộ lọc, tối đa 50.000 dòng, ghi theo stream; phân trang trả `{ items, total, page, pageSize }`.

## Done when

- Story 6.1–6.8 đạt mọi tiêu chí chấp nhận trong epics.md và DoD chung (epics.md › "Quy ước cho mọi story").
- Mọi thống kê đúng phạm vi vai trò và xuất được Excel (PRD mục 5.10); ma trận phạm vi e2e xanh cho mọi endpoint `/stats/*`, `/customers/:id/usage`, `/customers/:id/logins` và các biến thể `format=xlsx`; nhân viên B gọi dashboard ngay sau A vẫn chỉ thấy số của mình (Story 6.2 TCCN 4).
- Số liệu doanh thu đúng với dữ liệu mẫu cố định, kể cả đơn ở ranh giới 00:00 giờ VN (Story 6.3 TCCN 4); doanh thu tháng của một nhân viên ở trang Doanh thu bằng số ở trang Nhân viên (Story 1.10).
- Admin xem được doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm từ dashboard (product-brief mục 6; initiative Done when).
- Thống kê theo tài khoản dưới 1 giây với 50.000 khách, kết quả `EXPLAIN` ghi trong Dev Notes (Story 6.7 TCCN 2; NFR-02).
- `pnpm lint && pnpm typecheck && pnpm test` và `pnpm --filter api test:e2e` xanh (epics.md › DoD; AGENTS.md › Kiểm thử).

## Boundaries

- Người được tính doanh số (`creditedToId`) và tỉ lệ hoa hồng (`commissionRate`) chốt vào đơn lúc xác nhận ở Story 2.9 (cột có từ Story 1.10); Epic 6 chỉ đọc (Decision 2026-12-05 ở Notes).
- Xuất Excel nhật ký (bỏ khỏi Story 1.8), Excel khách và đơn (Story 2.4, 2.12 để lại) làm ở Story 6.1 (TCCN 2, 3).
- Story 6.4 đổi đích nút [Xem danh sách] của hộp thoại tóm tắt ở Story 5.3 (Story 6.4 TCCN 4); số trong hộp thoại vẫn của Story 5.3.
- Ghi `UsageDaily`, `LoginEvent`, `ClientSession`, `lastSeenAt`: Story 3.2, 3.3. Tab Thiết bị, Phiên đăng nhập: Story 3.7. Epic 6 chỉ đọc.
- `RenewModal` và luồng xác nhận đơn dùng ở Dashboard, Lịch hết hạn là của Story 2.9, không viết lại.
- Cache dashboard nhiều instance (Redis): ngoài phạm vi (ADR-10). Rà soát bảo mật endpoint thống kê và nghiệm thu: Epic 7.

## References

- parent — _bmad-output/initiative-license-system/initiative-license-system.md, section Requirements (R6)
- epics — docs/planning/epics.md › Epic 6
- prd — docs/planning/PRD.md mục 3, 5.3 (FR-24, FR-28), 5.5 (FR-53), 5.10, 5.13 (FR-121), 6 (NFR-02, NFR-04, NFR-05)
- architecture — docs/planning/architecture.md mục 2 (ADR-10), 3, 5, 6.2, 6.3, 7 (phân trang, `format=xlsx`), 7.1 (Thống kê), 7.3, 7.4, 8.5 (mã trạng thái, `reason` của lượt đăng nhập), 9 (`login-summary`, điều kiện `EXPIRED`), 10, 13 (ma trận phạm vi)
- design — docs/planning/ux-design.md mục 1, 2, 3.1 (hộp thoại tóm tắt), 3.2, 3.3, 3.5, 3.6 (RenewModal), 3.8, 3.9, 3.10, 5
- brief — docs/planning/product-brief.md mục 6
- review — _bmad-output/initiative-license-system/architect-review-2026-12-03.md mục 2.9, 2.10, 3.2
- rules — AGENTS.md

## Notes

- Open question (đã giải quyết bằng Decision ngay dưới): architect-review mục 2.9 (chờ PM), doanh thu "theo nhân viên" tính theo người tạo đơn hay người phụ trách hiện tại; ghi ở Notes của initiative. Liên quan Story 6.2, 6.3.
- Decision (2026-12-05): doanh thu, số đơn và hoa hồng theo nhân viên tính theo `Order.creditedToId` (nhân viên xác nhận thu tiền, hoặc người tạo đơn khi Admin xác nhận thay; chốt lúc xác nhận), thay cho mặc định "người tạo đơn" trước đây; số liệu về khách vẫn theo người phụ trách. Cột và index có từ Story 1.10. PRD mục 5.10, FR-106; architecture 6.3, mục 10; Story 6.2 TCCN 5, 6.3 TCCN 5, 6.8 TCCN 1–2. (architect-review mục 2.9)
- Decision (2026-12-10): Không cần `prd-epic`, `ux-epic`, `arch-epic`: epics.md › Epic 6 cùng PRD mục 5.10, architecture mục 6.3, 7, 7.1, 10 và ux-design mục 3.2, 3.9, 3.10 (References) đã chốt chỉ số, phạm vi, SQL tham chiếu và bố cục. Câu chưa chốt ghi Open question ở Notes của story, kèm lựa chọn cho build không người giám sát.
- Decision (2026-12-10): Chia đúng 8 story của epics.md › Epic 6, giữ tên, ranh giới và tiêu chí chấp nhận; id entry = số story (ref `6.3` là Story 6.3).
- Decision (2026-12-10): Thứ tự build 6.1 → 6.3 → 6.8 → 6.4 → 6.2 → 6.5 → 6.6 → 6.7. Story 6.1 có `ExportService` mà mọi story sau dùng cho `format=xlsx`; Story 6.3 dựng module thống kê, `DateRangeFilter` (TCCN 2 "dùng chung cho mọi trang thống kê"), ô chọn nhân viên và truy vấn doanh thu mà 6.2, 6.8 dùng lại; 6.8 lên sớm vì cùng làn tiền với 6.3 và rủi ro cao; 6.4 trước 6.2 vì thẻ Sắp hết hạn, Đã hết hạn của Dashboard mở các tab của Lịch hết hạn (UX 3.2); 6.7 sau 6.5 vì bấm dòng mở tab Sử dụng (FR-103).
- Decision (2026-12-10): `after` ghim mức story. 6.1 sau 1.8 (trang Nhật ký), 2.2 (phạm vi, ma trận), 2.4 (danh sách khách), 2.11 (ô chọn nhiều dòng cho xuất các dòng đã chọn), 2.12 (danh sách đơn). 6.3 sau 6.1, 1.10 (`creditedToId`, `StaffService.stats`, danh sách nhân viên), 2.3 (gói), 2.9 (đơn hoàn tất, `creditedToId`, `paidAt`), 2.11 (đơn `VOIDED`). 6.8 sau 6.3, 1.10 (tỉ lệ của nhân viên), 2.9 (`commissionRate` chốt trên đơn). 6.4 sau 6.1, 6.3 (module, ô chọn nhân viên), 1.9 (`warnDays`), 2.4 (`customerStatusWhere`, danh sách theo ngày hết hạn), 2.9 (`RenewModal`), 5.3 (hộp thoại tóm tắt). 6.2 sau 6.3 (truy vấn doanh thu), 6.4 (đích của thẻ), 1.10, 2.4, 2.9, 2.10 (khách dùng thử), 3.2 (`LoginEvent`), 3.3 (`lastHeartbeatAt` cho "Đang online"). 6.5 sau 6.3, 2.5 (trang chi tiết khách), 3.2, 3.3 (`UsageDaily`, `ClientSession`), 3.7 (cùng sửa các tab của chi tiết khách). 6.6 sau 6.3, 6.5 (cùng sửa các tab của chi tiết khách), 2.5, 3.2, 3.7. 6.7 sau 6.5 (tab Sử dụng), 2.9, 3.2, 3.3.
- Decision (2026-12-10): mỗi story thống kê thêm service và route của mình vào module `stats` do Story 6.3 dựng, chỉ thêm dòng đăng ký ở file module, `router.tsx`, `error-codes.ts`, `messages.vi.ts`, schema thống kê ở `packages/shared` và e2e ma trận phạm vi; các dòng đăng ký đó không tính là va chạm (như Decision 2026-12-09 của Epic 2). Build chạy tuần tự theo thứ tự bảng.
- Decision (2026-12-10): `exceljs` (backend) và Recharts (web) có trong architecture mục 3 nên không phải câu hỏi mở; story đầu tiên cần thư viện ghim phiên bản và thêm dòng bảng phiên bản (`exceljs`: Story 6.1, Recharts: Story 6.3).
- Decision (2026-12-10): Không ticket nào `hitl`. Mở file Excel bằng Excel / LibreOffice / Numbers, xem biểu đồ trên trình duyệt ghi ở Notes của story để người dùng làm sau; đo hiệu năng 50.000 khách (Story 6.7) chạy bằng lệnh riêng do build viết; build không chờ.
- Decision (2026-12-10): Không đặt `plan_checkpoint`, `done_checkpoint`: người dùng yêu cầu build mọi epic không người giám sát, ticket nối tiếp không dừng.
- Decision (2026-12-10): `deferred-work.md` không có việc nào thuộc Epic 6 (mục 1 đã do Story 2.2 nhận, mục 3 do Story 5.1 nhận, mục 2 và 4 thuộc cấu hình SMTP và quên mật khẩu web admin). Ghi chú cần mang theo từ plan Story 1.x, 2.1–2.4 nằm ở Notes của từng story.
- Decision (2026-12-10): `LoginEvent` và `UsageDaily` không có relation tới `Customer` trong `schema.prisma` (chỉ cột `customerId`). Story 6.2, 6.5, 6.6, 6.7 lọc phạm vi bằng SQL thô có tham số `JOIN "Customer" c` (6.6 dùng `LEFT JOIN` cho lượt không xác định được khách) với điều kiện phạm vi lấy từ `CustomerScopeService` (cùng `ownerId`, `deletedAt IS NULL`), không thêm migration relation. Chỉ Story 6.7 được thêm migration, và chỉ để tạo index cần cho NFR-02.
- Decision (2026-12-10): các dòng Assumption và lựa chọn của Open question ở Notes của story là mặc định cho build không người giám sát, chưa được người dùng xác nhận. Người dùng đổi ý thì sửa story trước khi build, hoặc ghi lại làm việc tiếp theo nếu story đã xong.
- Note cho PO / PM: Story 6.1 cho mọi endpoint danh sách phân trang đang có nhận `format=xlsx` (lựa chọn (b) ở Notes của Story 6.1). Danh sách thùng rác của Story 7.1 ra đời sau Epic 6 nên Story 7.1 phải tự thêm `format=xlsx` bằng `ExportService`; cần ghi vào Story 7.1 khi chia Epic 7.
- Waits on epic-license-api because: Story 6.2, 6.5, 6.6, 6.7 đọc `LoginEvent`, `UsageDaily`, `ClientSession`, `lastSeenAt` do Story 3.2, 3.3 ghi; Story 6.5, 6.6 thêm tab vào trang chi tiết khách mà Story 3.7 cũng sửa.
