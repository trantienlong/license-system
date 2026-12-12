---
id: 7
type: story
title: "Quản lý thiết bị và phiên trên web admin"
parent: epic-license-api
covers: [R7]
after: [2, 3, '2.5', '2.12']
refined: true
hitl: false
risk: medium
---

# Quản lý thiết bị và phiên trên web admin

## Description

Nhân viên phụ trách và Admin xem thiết bị và phiên đang mở của khách ở tab Thiết bị, Phiên đăng nhập trong trang chi tiết khách (khung do Story 2.5 dựng), gỡ một máy để khách dùng máy khác (máy bị gỡ nhận `DEVICE_REVOKED`, trả lại một suất) và đá một phiên. Hiệu lực được kiểm bằng đăng nhập (Story 3.2) và check (Story 3.3) thật.

## Requirements

1. **Xem thiết bị** (R7; TCCN 1, 3; FR-24; UX 3.5)
   **Given** khách K (`maxDevices` 2) có máy M1 đang dùng và máy M0 đã gỡ
   **When** nhân viên phụ trách gọi `GET /api/admin/customers/:id/devices` và mở tab Thiết bị
   **Then** API trả cả hai máy với tên máy, hệ điều hành, phiên bản, lần đầu, lần cuối, thời điểm gỡ
   **And** tab hiện các cột của UX 3.5, trạng thái "Đang dùng" / "Đã gỡ", nút [Gỡ máy] chỉ ở máy đang dùng, và số máy đang dùng / tối đa là 1 / 2

2. **Gỡ máy** (R7; TCCN 1, 3; FR-65)
   **Given** khách K có `maxDevices` 1, phiên P đang mở trên M1
   **When** nhân viên phụ trách bấm [Gỡ máy] M1 và xác nhận (`DELETE /api/admin/customers/:id/devices/:deviceId`)
   **Then** M1 có `revokedAt`, `revokedById` là người thao tác; P kết thúc với `DEVICE_REVOKED`; check bằng token của P nhận `401 DEVICE_REVOKED`
   **And** tab hiện M1 "Đã gỡ" và số máy 0 / 1 ngay, không cần tải lại; K đăng nhập được từ máy M2 mới (suất đã trả lại)

3. **Xem phiên** (R7; TCCN 2, 3; UX 3.5)
   **Given** khách K có một phiên đang mở và hai phiên đã kết thúc
   **When** gọi `GET /api/admin/customers/:id/sessions` và mở tab Phiên đăng nhập
   **Then** chỉ có phiên đang mở, với IP, tên máy, thời điểm bắt đầu, heartbeat cuối và nút [Đá phiên]

4. **Đá phiên** (R7; TCCN 2; FR-65)
   **Given** phiên P của K đang mở
   **When** người dùng bấm [Đá phiên] và xác nhận (`DELETE /api/admin/customers/:id/sessions/:sessionId`)
   **Then** P kết thúc với `REVOKED_BY_ADMIN`; check bằng token của P nhận `401 SESSION_REVOKED`
   **And** tab không còn P ngay sau thao tác; thiết bị của P vẫn đang dùng, K đăng nhập lại trên máy đó được

5. **Phạm vi** (R7; TCCN 4; C2)
   **Given** khách KA của nhân viên A, khách KB của B; thiết bị và phiên của KA
   **When** B gọi bốn route với KA, thiết bị và phiên của KA; A gọi với `deviceId` hoặc `sessionId` của KB đặt dưới đường dẫn của KA
   **Then** mọi request nhận 404 và không có gì đổi
   **And** ma trận phạm vi có dòng cho bốn route (A và ADMIN thành công, B nhận 404)

6. **Nhật ký** (R7; TCCN 4; FR-120; C5)
   **Given** các thao tác gỡ máy và đá phiên ở tiêu chí 2, 4
   **When** ADMIN xem trang Nhật ký và tab Nhật ký của K
   **Then** mỗi thao tác có đúng một bản ghi với hằng số mới trong `audit-actions.ts`, gắn `customerId` của K, có trước / sau
   **And** bản ghi không chứa token phiên hay `tokenHash`

## Boundaries

- Đăng nhập lại sau khi bị gỡ máy hoặc đá phiên: Story 3.2. Mã `401` khi phiên đã kết thúc: Story 3.3.
- Tab Lịch sử đăng nhập (`GET /customers/:id/logins`): Story 6.6. Tab Sử dụng: Story 6.5. Tab Giao dịch: Story 2.12.
- Kết thúc phiên khi khôi phục khách từ thùng rác (`ACCOUNT_DELETED`): Story 7.1.
- Must not change: khóa và xóa mềm khách không kết thúc phiên (Story 2.5); reset mật khẩu khách kết thúc phiên với `PASSWORD_RESET` (Story 2.5); các tab khác của trang chi tiết khách giữ nguyên.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R7)
- epics — docs/planning/epics.md › Epic 3, Story 3.7 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.5 (tab Thiết bị, Phiên đăng nhập), 5
- architecture — docs/planning/architecture.md mục 5 (`Device`, `ClientSession`, `SessionEndReason`), 6.3, 7.1 (Khách), 7.4, 11
- prd — docs/planning/PRD.md mục 3, 5.3 (FR-24), 5.7 (FR-65), 5.13 (FR-120)

## Notes

- Route mới dùng `CustomerScopeService.findCustomerOrThrow` (`apps/api/src/common/scope/customer-scope.service.ts`); thiết bị hoặc phiên không thuộc khách trong đường dẫn trả 404. Dòng ma trận thêm vào `apps/api/test/scope-matrix.e2e-spec.ts` (route ghi thành công ở nhiều vai trò cần một `ScopeRow` riêng cho mỗi vai trò, mỗi dòng một đích riêng).
- Gỡ máy kết thúc mọi phiên đang mở trên máy đó và đặt `revokedAt`, `revokedById` trong một transaction (architecture 7.4: guard trả `DEVICE_REVOKED` cho thiết bị đã thu hồi).
- Assumption: tab Phiên đăng nhập chỉ có phiên đang mở (UX 3.5 "phiên đang hoạt động"); lịch sử thuộc tab Lịch sử đăng nhập (Story 6.6).
- Assumption: gỡ máy đã gỡ hoặc đá phiên đã kết thúc trả 204 và không đổi gì, không ghi audit lần hai.
- Số máy đang dùng = thiết bị có `revokedAt` null (cùng cách tính cột số máy ở danh sách khách, Story 2.4). Sau thao tác, invalidate query chi tiết khách và danh sách khách (TanStack Query, hook trong `apps/admin/src/api/`).
- Khung hai tab có từ Story 2.5 trên trang `/customers/:id`; Story 2.12 điền tab Giao dịch trên cùng trang trước story này.
- Dữ liệu thiết bị và phiên trong test tạo bằng đăng nhập thật (Story 3.2) cho tiêu chí 2, 4; các ca còn lại có thể tạo thẳng qua Prisma.
- Story 3.2: login bỏ thu hồi thiết bị (đặt `revokedAt`, `revokedById` về null, cập nhật tên, `lastSeenAt`) khi máy đã gỡ đăng nhập lại và còn suất (số thiết bị chưa thu hồi < `maxDevices`); không còn suất thì 403 `DEVICE_LIMIT`, máy vẫn bị thu hồi. Vì vậy gỡ máy chỉ cần đặt `revokedAt` (và kết thúc phiên trên máy đó) là trả lại một suất. Test helper trong `apps/api/test/support/client-sessions.ts`: `clientLogin`, `createLoginCustomer`, `randomFingerprint`.
