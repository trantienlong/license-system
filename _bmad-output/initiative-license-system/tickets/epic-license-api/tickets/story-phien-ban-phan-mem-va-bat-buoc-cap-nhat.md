---
id: 4
type: story
title: "Phiên bản phần mềm và bắt buộc cập nhật"
parent: epic-license-api
covers: [R4]
after: [2, 3, '1.9']
refined: true
hitl: false
risk: medium
---

# Phiên bản phần mềm và bắt buộc cập nhật

## Description

Admin quản lý danh sách phiên bản app (số phiên bản, ngày phát hành, link tải, ghi chú) và chọn bản mới nhất, bản tối thiểu trên trang Phiên bản app; envelope của login, check, heartbeat mang khối `update`, và app cũ hơn bản tối thiểu nhận `UPDATE_REQUIRED` để phần mềm chỉ hiện màn hình cập nhật (Story 4.6). Story điền khối `update` mà Story 3.3 để mặc định, trong bộ xây envelope dùng chung với login (Story 3.2).

## Requirements

1. **Quản lý phiên bản** (R4; TCCN 1; FR-115)
   **Given** ADMIN đăng nhập
   **When** tạo phiên bản `1.2.0` và `1.4.0` (ngày phát hành, link tải, ghi chú), sửa link tải của `1.4.0`, xóa một phiên bản không được chọn, và tạo `1.4` hoặc tạo lại `1.2.0`
   **Then** `GET /api/admin/app-versions` trả danh sách đúng dữ liệu đã lưu
   **And** `1.4` nhận `400 VALIDATION_ERROR` (không phải semver), `1.2.0` lần hai nhận `409` với mã mới trong `packages/shared`

2. **Chọn bản mới nhất, tối thiểu** (R4; TCCN 1)
   **Given** danh sách có `1.2.0` và `1.4.0`
   **When** `PUT /api/admin/settings/app {latestVersion: "1.4.0", minSupportedVersion: "1.2.0"}`, rồi `PUT` với `latestVersion` là `1.5.0` (chưa có trong danh sách), rồi với `minSupportedVersion` là `abc`
   **Then** lần đầu lưu được và trang Phiên bản app hiện đúng hai giá trị sau khi tải lại
   **And** hai lần sau nhận `400 VALIDATION_ERROR` nêu đúng trường, cấu hình không đổi

3. **Khối `update` trong envelope** (R4; TCCN 2; FR-71; architecture 8.1)
   **Given** latest `1.4.0`, min `1.2.0`, khách còn hạn
   **When** phần mềm bản `1.3.0` gọi check (header `X-App-Version`), và bản `1.4.0` gọi check
   **Then** bản `1.3.0` nhận `status` `ACTIVE`, `update` = `{required: false, available: true, latest: "1.4.0", min: "1.2.0", url, notes}` với `url`, `notes` là link tải và ghi chú của `1.4.0`
   **And** bản `1.4.0` nhận `available` false

4. **Bắt buộc cập nhật** (R4; TCCN 2; FR-71; architecture 8.1)
   **Given** min `1.2.0`; phần mềm bản `1.1.9` (so sánh semver, không so chuỗi: `1.10.0` mới hơn `1.9.0`)
   **When** khách còn hạn, khách dùng thử, khách hết hạn, khách chưa kích hoạt, khách bị khóa, khách đã xóa lần lượt gọi check, heartbeat, và đăng nhập
   **Then** khách còn hạn và khách dùng thử nhận `UPDATE_REQUIRED` với `update.required` true ở cả check, heartbeat lẫn envelope đăng nhập
   **And** các khách còn lại giữ `EXPIRED`, `PENDING_PAYMENT`, `LOCKED`, `DELETED`; với min `1.9.0`, bản `1.10.0` nhận `ACTIVE`, không phải `UPDATE_REQUIRED`

5. **Chưa cấu hình phiên bản** (R4; TCCN 2)
   **Given** `latestVersion` và `minSupportedVersion` là null (mặc định từ Story 1.9)
   **When** phần mềm bất kỳ bản nào gọi check
   **Then** `update.required` và `update.available` đều false, trạng thái không bị đổi thành `UPDATE_REQUIRED`

6. **Trang Phiên bản app** (R4; TCCN 3; UX 3.12)
   **Given** ADMIN mở menu "Phiên bản app"
   **When** xem trang, thêm, sửa, xóa phiên bản và chọn hai ô cấu hình
   **Then** trang có bảng phiên bản (số phiên bản, ngày phát hành, link tải, ghi chú) và hai ô "Phiên bản mới nhất", "Phiên bản tối thiểu" chỉ chọn được bản có trong danh sách
   **And** chuỗi giao diện tiếng Việt, có trạng thái rỗng, đang tải, lỗi theo UX mục 5; STAFF không thấy menu và mở thẳng `/app-versions` bị chặn như các trang chỉ Admin khác

7. **Phân quyền, nhật ký** (R4; C2, C5)
   **Given** STAFF đăng nhập
   **When** gọi mọi route `/api/admin/app-versions*` và `GET`, `PUT /api/admin/settings/app`, và chạy ma trận phạm vi
   **Then** STAFF nhận 403, ADMIN thành công; ma trận có dòng cho từng route
   **And** mỗi lần tạo, sửa, xóa phiên bản có một bản ghi audit với hằng số mới trong `audit-actions.ts`; `PUT /settings/app` ghi `SETTINGS_UPDATE` với giá trị trước / sau

## Boundaries

- Màn hình Bắt buộc cập nhật và gợi ý cập nhật trong phần mềm: Story 4.6.
- Phát hành file cài đặt, ký bản build của app Tauri: ngoài phạm vi (link tải do Admin nhập).
- Must not change: thứ tự ưu tiên `DELETED` > `LOCKED` > `EXPIRED` / `PENDING_PAYMENT` > `UPDATE_REQUIRED` > `TRIAL` / `ACTIVE` (architecture 8.1); bốn nhóm cấu hình của Story 1.9 giữ nguyên route và dạng dữ liệu.

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-license-api/epic-license-api.md, section Requirements (R4)
- epics — docs/planning/epics.md › Epic 3, Story 3.4 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- design — docs/planning/ux-design.md mục 3.12 (Phiên bản app), 4.6, 5
- architecture — docs/planning/architecture.md mục 5 (`AppVersion`, khóa Setting `app`), 7.1 (Phiên bản, Cấu hình), 7.2, 8.1
- prd — docs/planning/PRD.md mục 5.7 (FR-71), 5.12 (FR-115)

## Notes

- Open question: xóa phiên bản đang được chọn làm mới nhất hoặc tối thiểu. Phương án: (a) chặn bằng `409` với mã mới `APP_VERSION_IN_USE`; (b) cho xóa và đặt cấu hình đó về null. Build không người giám sát làm theo (a).
- Open question: bản tối thiểu mới hơn bản mới nhất. Phương án: (a) từ chối `400 VALIDATION_ERROR`; (b) cho phép. Build không người giám sát làm theo (a).
- Assumption: thêm `GET /api/admin/settings/app` (ADMIN) để trang đọc giá trị hiện tại; architecture 7.1 chỉ ghi `PUT /settings/app`, và `GET /settings/:group` không gồm nhóm `app`. Mỗi trường nhận null (bỏ chọn) hoặc một phiên bản có trong danh sách.
- Assumption: số phiên bản không sửa được sau khi tạo (sai thì xóa rồi tạo lại); `AppVersion` không có `deletedAt` nên xóa là xóa hẳn và không vào thùng rác (PRD FR-125 không liệt kê phiên bản).
- Assumption: so sánh semver bằng gói `semver` (thêm vào api, ghim chính xác, ghi lý do vào Dev Notes và bảng phiên bản architecture mục 3); schema Zod ở `packages/shared` kiểm định dạng semver bằng biểu thức chính quy của semver.org.
- Nhóm `app` đã có trong `SETTING_DEFAULTS` (`apps/api/src/modules/settings/defaults.ts`, `latestVersion`, `minSupportedVersion` null) nhưng chưa có route; ghi qua hàm cập nhật riêng của `SettingsService` có `FOR UPDATE` và audit `SETTINGS_UPDATE` với `entityId` là tên nhóm (Story 1.9). `EDITABLE_SETTING_GROUPS` (`packages/shared/src/schemas/settings.ts`) chỉ có bốn nhóm, giữ nguyên.
- Menu "Phiên bản app" (`/app-versions`) đã có trong `apps/admin/src/navigation.ts`, `adminOnly`; thay trang giữ chỗ bằng trang thật trong `PAGE_COMPONENTS` (`router.tsx`), không đổi path.
- `appVersion` lấy từ header `X-App-Version` ở check, heartbeat và từ body ở login (architecture 7.2).
- Story 3.3: buildLicensePayload (apps/api/src/modules/license/license-payload.ts) đang trả update: null; Story 3.4 điền khối update (kiểu LicenseUpdateInfo trong packages/shared/src/license-status.ts) và thêm UPDATE_REQUIRED vào licenseStatus (sau EXPIRED / PENDING_PAYMENT, trước TRIAL / ACTIVE; ClientSessionContext.appVersion đã là semver hợp lệ, SEMVER_PATTERN ở schemas/client-license.ts).
