---
title: 'Story 1.5: Khung web admin và đăng nhập (frontend)'
type: feature
ticket: '5'
created: '2026-12-07'
status: built
baseline_revision: 'cf56fceb0af5aa081e21cc6033e5a00e4b481ee2'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 1
followup_review_recommended: false
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/planning/ux-design.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** `apps/admin` mới có một trang giữ chỗ. Chưa có trang đăng nhập, router, layout, menu theo vai trò, tự làm mới phiên hay component hiển thị dùng chung. Mọi trang của Story 1.6 trở đi đều cần khung này.

**Approach:**
- Gọi các API đăng nhập của Story 1.4 (`/api/admin/auth/login|refresh|logout|me`) qua một axios instance. Instance này tự làm mới token một lần cho mọi 401 đồng thời.
- Access token và người dùng lưu trong bộ nhớ (zustand). Refresh token chỉ nằm trong cookie HttpOnly.
- React Router: `/login` công khai, các trang khác nằm trong `AdminLayout` có sidebar theo vai trò. Trang Admin bọc `RequireRole`.
- Các trang chưa làm dùng một trang giữ chỗ chung.
- Thêm `Money`, `DateTimeText`, `StatusTag`, `DaysLeftTag`, ConfigProvider `vi_VN`, dayjs `Asia/Ho_Chi_Minh`.

## Boundaries & Constraints

**Always:**
- Chuỗi giao diện tiếng Việt, sentence case, nút bắt đầu bằng động từ. Thông điệp lỗi lấy theo `code` từ `ERROR_MESSAGES` của `@license-system/shared`.
- Component không gọi axios trực tiếp. Gọi API qua hàm và hook TanStack Query trong `src/api/`. Tên file frontend dạng kebab-case (giữ `App.tsx`, `main.tsx` có sẵn).
- Access token chỉ ở bộ nhớ: không lưu `localStorage` / `sessionStorage`, không log token.
- Thư viện mới ghim chính xác (không `^` / `~`). Thêm dòng vào bảng phiên bản `architecture.md` mục 3.
- Test Vitest chạy với `TZ=UTC` (script `test` hiện có).

**Never:**
- Không sửa backend (`apps/api`), không thêm endpoint.
- Không làm phần của story khác:
  - trang Đổi mật khẩu và chuyển hướng `mustChangePassword` (1.6);
  - link "Quên mật khẩu?", trang đặt lại mật khẩu (1.7);
  - trang Nhật ký (1.8), Cấu hình và `GET /settings/public` (1.9), Nhân viên (1.10);
  - ô Tìm khách (Epic 2), chuông (5.2), modal tóm tắt sau đăng nhập (5.3);
  - banner mất kết nối;
  - `customerStatus()` và `daysLeft()` (2.1).
- Không thêm Recharts, `socket.io-client`, `@testing-library/user-event`, thư viện adapter Zod cho antd, hay mock HTTP (`msw`, `axios-mock-adapter`). Test dùng `adapter` tự viết của axios.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Đăng nhập đúng | `/login`, POST login 200 → GET me 200 | Vào khung, về `state.from` hoặc `/`. Header hiện `fullName` | – |
| Sai mật khẩu | login 401 `INVALID_CREDENTIALS` | Alert "Sai tên đăng nhập hoặc mật khẩu.", ở lại `/login` | Không gọi refresh |
| Khóa tạm | login 423 `ACCOUNT_TEMP_LOCKED` | Alert "Tài khoản tạm khóa 15 phút do nhập sai nhiều lần." | – |
| Tài khoản bị khóa | login 403 `ACCOUNT_DISABLED` | Alert "Tài khoản đã bị khóa. Liên hệ Admin." | – |
| Mạng lỗi khi đăng nhập | không có response | Alert "Không kết nối được máy chủ. Kiểm tra mạng và thử lại." | – |
| Ô trống | bấm Đăng nhập khi trống | "Nhập tên đăng nhập" / "Nhập mật khẩu" dưới ô | Không gửi request |
| Mở lại trang (F5) | chưa có token, URL bảo vệ | Spin → refresh → me → hiện trang | Refresh lỗi bất kỳ → `/login` |
| Ba 401 đồng thời | token hết hạn, 3 request | Đúng 1 POST refresh. Cả 3 gửi lại với token mới, thành công | – |
| 401 với token cũ | token trong store đã đổi | Gửi lại với token hiện tại | Không refresh thêm |
| Gửi lại vẫn 401 | request đã thử lại một lần | Reject lỗi 401 | Không refresh lần hai |
| Refresh bị từ chối | refresh 401 / 403 | Mọi request chờ bị reject. Kết thúc phiên, về `/login` | Xóa cache query |
| Refresh lỗi tạm | refresh 5xx / mạng | Request chờ reject đúng lỗi đó. Giữ phiên | Không về `/login` |
| Bị tắt khi đang dùng | request bất kỳ 403 `ACCOUNT_DISABLED` | Kết thúc phiên. `/login` hiện "Tài khoản đã bị khóa. Liên hệ Admin." | – |
| Request auth | 401 từ `/auth/login`, `/auth/refresh`, `/auth/logout` | Trả lỗi nguyên trạng | Không refresh |
| Đăng xuất | menu người dùng → "Đăng xuất" | POST logout, về `/login`, xóa cache | Logout lỗi vẫn kết thúc phiên |
| STAFF mở `/staff` | role STAFF | Result 403 "Bạn không có quyền với dữ liệu này.", không có tiêu đề "Nhân viên" | – |
| ADMIN mở `/staff` | role ADMIN | Tiêu đề "Nhân viên" (trang giữ chỗ) | – |
| Đường dẫn lạ | `/abc` khi đã đăng nhập | Result 404 "Không tìm thấy trang." trong layout | – |
| Đã đăng nhập vào `/login` | status `authenticated` | Chuyển về `/` | – |

</intent-contract>

## Code Map

**Hợp đồng API, chỉ đọc** (`apps/api/src/modules/admin-auth/admin-auth.controller.ts`; global prefix `/api`):
- `POST /api/admin/auth/login {username,password}`
  - 200 → `AdminTokenResponse {accessToken, expiresIn}`, kèm cookie `refresh_token` (HttpOnly, Secure, SameSite=Strict, Path=`/api/admin/auth`).
  - Lỗi: 401 `INVALID_CREDENTIALS`, 423 `ACCOUNT_TEMP_LOCKED`, 403 `ACCOUNT_DISABLED`, 400 `VALIDATION_ERROR`.
- `POST /api/admin/auth/refresh` (chỉ dùng cookie)
  - 200 → cùng dạng với login.
  - 401 / 403 → server xóa cookie. 5xx → giữ cookie.
- `POST /api/admin/auth/logout` → 204, công khai.
- `GET /api/admin/auth/me` (Bearer) → `AdminMe`.
  - 401 `UNAUTHORIZED` khi token sai hoặc hết hạn.
  - 403 `ACCOUNT_DISABLED` khi user bị tắt, có độ trễ cache ≤ 30 giây.
- Lỗi luôn có dạng `{error:{code,message,details}}`.

**`packages/shared/src`:**
- `schemas/admin-auth.ts`: `adminLoginSchema` (trim, chữ thường username), `ADMIN_USERNAME_MAX_LENGTH` 100, `ADMIN_PASSWORD_MAX_LENGTH` 256, `AdminTokenResponse`, `AdminMe`.
- `messages.vi.ts` `ERROR_MESSAGES`. `error-codes.ts` `ErrorCode`, `ApiErrorBody`. `enums.ts` `AdminRole`. `index.ts` re-export mọi file. Test shared là `*.spec.ts` chạy bằng Vitest.

**`apps/admin`:**
- `package.json`: ESM. Script `test` = `TZ=UTC vitest run`.
- `vite.config.ts`: đã có proxy `/api` và `/ws` → `http://localhost:3000`, Vitest jsdom, `setupFiles: ./src/setup-tests.ts`. Không cần đổi.
- `src/App.tsx`, `src/App.test.tsx`: trang giữ chỗ, thay thế. `src/main.tsx`: StrictMode + `App`. `src/setup-tests.ts`: jest-dom + cleanup.
- jsdom thiếu `window.matchMedia`, antd Layout / Grid cần nó → stub trong `setup-tests.ts` nếu test báo lỗi.

**Thư viện, đã kiểm tra trên npm:**
- `react-router` 8.5.3: ESM, gói `react-router` (không có `-dom`). Có `BrowserRouter`, `MemoryRouter`, `Routes`, `Route`, `Navigate`, `Outlet`, `useLocation`, `useNavigate`.
- `@tanstack/react-query` 5.108.6, `axios` 1.22.0, `zustand` 5.1.0.
- `dayjs` 1.11.23: antd đang dùng đúng bản này trong lockfile, ghim trùng để chỉ có một bản.

**antd 6.7.2:**
- Locale: `antd/locale/vi_VN`, dayjs `dayjs/locale/vi`. Placeholder DatePicker tiếng Việt là "Chọn thời điểm".
- `<Tag color="red">` render class `ant-tag-red` (preset: red, orange, gold, green, blue). `color="default"` → `ant-tag-default` (xám).

**`docs/planning/architecture.md` mục 3:** bảng phiên bản, thêm một dòng cho Story 1.5.

## Tasks & Acceptance

**Execution:**

*Lượt 2 (sau review lượt 1, xem Plan Change Log):*
- [x] Toàn bộ task dưới đây -- áp lại diff lượt 1 bằng `git apply` lên `baseline_revision` (đường dẫn ở Plan Change Log, mục KEEP), chạy `pnpm install`, rồi chỉ sửa đúng ba điểm của Plan Change Log -- giữ nguyên phần đã đạt.

*Shared:*
- [x] `packages/shared/src/enums.ts`, `enums.spec.ts` -- thêm `CustomerStatus` (`ACTIVE`, `TRIAL`, `EXPIRING_SOON`, `EXPIRED`, `LOCKED`, `PENDING_PAYMENT`, `DELETED`) cùng dạng `AdminRole` -- kiểu cho `StatusTag`; Story 2.1 dùng lại cho `customerStatus()`.
- [x] `packages/shared/src/money.ts`, `money.spec.ts`, `index.ts` -- thêm `formatVnd(amount)`:
  - 1250000 → `1.250.000 ₫`; 0 → `0 ₫`; −50000 → `-50.000 ₫`;
  - không phải số nguyên an toàn → `RangeError`.

*Admin, hạ tầng:*
- [x] `apps/admin/package.json` -- thêm 5 thư viện ở Code Map, ghim chính xác. Chạy `pnpm install`.
- [x] `apps/admin/src/utils/vn-time.ts` -- extend `utc` + `timezone`, `dayjs.locale('vi')`, `dayjs.tz.setDefault(VN_TZ)`. Export `VN_TZ` và `formatVnDateTime(value)` (`DD/MM/YYYY HH:mm` giờ VN).
- [x] `apps/admin/src/utils/api-error.ts` -- `apiErrorCode(err)`, `apiErrorMessage(err)`:
  - lấy `ERROR_MESSAGES[code]` theo `code` trong body;
  - không có thì `error.message` của server;
  - không có response → "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.";
  - còn lại → `ERROR_MESSAGES.INTERNAL_ERROR`.
- [x] `apps/admin/src/auth/auth-store.ts` -- store zustand `useAuthStore` (Design Notes).
- [x] `apps/admin/src/api/query-client.ts` -- `queryClient` dùng chung (`retry: false`, `refetchOnWindowFocus: false`).
- [x] `apps/admin/src/api/http.ts` -- axios instance `http` (`baseURL: '/api/admin'`):
  - interceptor gắn Bearer;
  - `refreshAccessToken()` single-flight;
  - interceptor 401 / `ACCOUNT_DISABLED`;
  - 401 trả nguyên trạng chỉ cho đúng ba endpoint công khai `/auth/login`, `/auth/refresh`, `/auth/logout`. Endpoint `/auth/*` cần Bearer (`/auth/me`, `/auth/change-password` của Story 1.6) vẫn được làm mới và gửi lại (Design Notes);
  - `endSession(reason?)`: store `clear(reason)` + `queryClient.clear()`.
  - Hành vi theo Matrix.
- [x] `apps/admin/src/api/admin-auth.ts` -- hàm `login`, `logout`, `fetchMe`, `restoreSession`. Hook `useLogin`, `useLogout`, `useRestoreSession`.
- [x] `apps/admin/src/hooks/use-me.ts` -- `useMe()` trả `AdminMe | null` từ store.

*Admin, router và layout:*
- [x] `apps/admin/src/auth/require-auth.tsx`, `apps/admin/src/auth/require-role.tsx` -- route layout (render `<Outlet/>`):
  - `RequireAuth`: `unknown` → Spin + restore; `anonymous` → `<Navigate to="/login" state={{from}}>`.
  - `RequireRole roles`: sai vai trò → `Result` 403 với `ERROR_MESSAGES.FORBIDDEN`.
- [x] `apps/admin/src/navigation.ts` -- `PAGES` (path, title, `adminOnly`) và `menuItems(role)` theo Design Notes. Nguồn duy nhất cho menu và route.
- [x] `apps/admin/src/layouts/admin-layout.tsx` -- antd Layout:
  - header cố định: logo chữ "License Admin" bên trái; `fullName` ▾ bên phải, Dropdown có mục "Đăng xuất";
  - đăng xuất chủ động về `/login` không mang `state.from` (Design Notes, mục "Đăng xuất");
  - Sider + Menu theo `menuItems(role)`, mục chọn và submenu mở theo `location.pathname`;
  - Content render `<Outlet/>`.
- [x] `apps/admin/src/pages/placeholder/placeholder-page.tsx` -- `Title` (tên trang) + "Trang đang được xây dựng.".
- [x] `apps/admin/src/pages/not-found/not-found-page.tsx` -- Result 404 "Không tìm thấy trang.".
- [x] `apps/admin/src/pages/login/login-page.tsx` -- trang đăng nhập (Design Notes). Đã `authenticated` thì chuyển về `/`.
- [x] `apps/admin/src/router.tsx` -- `AppRoutes` (`<Routes>`):
  - `/login`;
  - `RequireAuth` → `AdminLayout` → route từ `PAGES`, trang `adminOnly` nằm trong `RequireRole roles={[ADMIN]}`;
  - `*` → NotFound.
- [x] `apps/admin/src/app-providers.tsx`, `App.tsx`, `main.tsx` -- providers: `QueryClientProvider` → `ConfigProvider locale={viVN}` → antd `App`. `App` = providers + `BrowserRouter` + `AppRoutes`.

*Admin, component:*
- [x] `apps/admin/src/components/money.tsx`, `date-time-text.tsx` -- `Money {value:number}` → `formatVnd`. `DateTimeText {value: string|Date|null|undefined}` → `formatVnDateTime`, rỗng → "—".
- [x] `apps/admin/src/components/customer-color.ts`, `status-tag.tsx`, `days-left-tag.tsx` -- bảng màu và nhãn theo Design Notes.

*Test và tài liệu:*
- [x] `apps/admin/src/test-utils.tsx` -- `renderApp(path, session?)`: providers + `MemoryRouter` + `AppRoutes`. Helper đặt `http.defaults.adapter` giả và reset store / `queryClient` giữa các test.
- [x] Test Vitest (đặt cạnh file nguồn, `*.test.ts(x)`), phủ mọi dòng Matrix và AC dưới đây:
  - `api/http.test.ts`, thêm ca: `GET /auth/me` (và một `POST /auth/change-password` giả) gửi bằng token hết hạn nhận 401 → đúng một refresh → gửi lại bằng token mới → 200;
  - `pages/login/login-page.test.tsx`;
  - `layouts/admin-layout.test.tsx` (menu + `RequireRole` + 404 + đăng xuất), thêm ca: ADMIN đăng xuất ở `/settings`, rồi STAFF đăng nhập → vào Dashboard (`/`), không thấy Result 403;
  - `auth/require-auth.test.tsx` (F5);
  - `components/*.test.tsx`;
  - `utils/vn-time.test.ts`;
  - `App.test.tsx` thay test giữ chỗ.
- [x] `docs/planning/architecture.md` -- mục 3, thêm dòng "react-router · @tanstack/react-query · axios · dayjs · zustand (Story 1.5)" với 5 phiên bản trên.

**Acceptance Criteria:**
- Given trang `/login` và server trả lần lượt 401 `INVALID_CREDENTIALS`, 423 `ACCOUNT_TEMP_LOCKED`, 403 `ACCOUNT_DISABLED`, when bấm "Đăng nhập", then trang hiện đúng thông điệp tương ứng.
- Given trang `/login` và server trả login 200 rồi `me` 200, when bấm "Đăng nhập", then thấy khung web admin: logo "License Admin", `fullName`, tiêu đề "Dashboard".
- Given access token hết hạn, when ba request gửi cùng lúc và cùng nhận 401, then adapter ghi nhận đúng một lần gọi `/auth/refresh` và cả ba promise trả 200 với token mới. Given refresh trả 401, when render app ở `/customers` rồi một request nhận 401, then màn hình hiện form đăng nhập.
- Given STAFF đã đăng nhập, when xem sidebar, then không có nhóm "Admin" và không có "Nhân viên", "Cấu hình", nhưng có "Thùng rác" và "Hoa hồng". When mở `/staff`, then không có tiêu đề "Nhân viên" và có "Bạn không có quyền với dữ liệu này.". Given ADMIN, then sidebar có nhóm "Admin" và `/staff` hiện tiêu đề "Nhân viên".
- Given tiến trình test chạy `TZ=UTC` (test tự kiểm tra `Intl.DateTimeFormat().resolvedOptions().timeZone === 'UTC'`), when `DateTimeText` nhận `2026-12-03T17:00:00Z`, then hiện `04/12/2026 00:00`. When render `DatePicker` trong `AppProviders`, then placeholder là "Chọn thời điểm".
- Given `warnDays = 2`, when render `Money` 1250000, then hiện `1.250.000 ₫`. When render `StatusTag` và `DaysLeftTag` cho từng dòng của bảng màu (Design Notes), then Tag có class màu đúng. `EXPIRING_SOON` + `isTrial` có thêm Tag xanh dương "Dùng thử".
- Given mã nguồn sau thay đổi, when chạy `pnpm --filter admin build`, then build Vite thành công.

## Implementation Notes

- Thư viện: chỉ thêm 5 gói của Code Map, ghim chính xác (`react-router` 8.5.3, `@tanstack/react-query` 5.108.6, `axios` 1.22.0, `zustand` 5.1.0, `dayjs` 1.11.23). Lockfile chỉ có một bản `dayjs` (1.11.23). `architecture.md` mục 3 thêm một dòng.
- `auth-store.ts`: ngoài interface của Design Notes có thêm:
  - action `clearEndReason()`, để trang đăng nhập xóa lý do khi gửi lại;
  - (lượt 2) cờ `signedOut` và action `signOut()`, xem mục "Đăng xuất" bên dưới. `setSession` và `clear` đặt lại `signedOut: false`.
- `http.ts`:
  - Interceptor request luôn gắn token hiện tại của store, nên lần gửi lại tự dùng token mới.
  - 401 không làm mới khi: request thuộc `PUBLIC_AUTH_PATHS` (`/auth/login`, `/auth/refresh`, `/auth/logout`, so khớp đúng path, bỏ query), có `skipAuthRefresh`, đã `retried`, hoặc store không có token. Điều kiện cuối là thêm, để không gọi refresh khi phiên đã kết thúc. (Lượt 2: `/auth/me`, `/auth/change-password` không còn bị loại trừ.)
  - Hệ quả phụ của lượt 2 (chấp nhận được): nếu `GET /auth/me` ngay sau login hoặc sau refresh khôi phục mà nhận 401 (gần như không xảy ra), interceptor làm mới thêm một lần rồi gửi lại; vẫn 401 thì reject như cũ và phiên thành `anonymous`.
  - Refresh bị từ chối 401 / 403 thì `endSession(reason)`, `reason` là `ACCOUNT_DISABLED` nếu lỗi mang mã đó. Nhờ vậy lý do không bị xóa mất khi chính request refresh đã kết thúc phiên với `ACCOUNT_DISABLED`.
  - `refreshAccessToken` không gắn lại token nếu phiên đã `anonymous` trong lúc chờ (ví dụ vừa đăng xuất).
- Khôi phục phiên: `useRestoreSession` là `useQuery` (`enabled` khi `unknown`, `gcTime: 0`), nên StrictMode chỉ gọi một lần. `restoreSession` lỗi bất kỳ thì `clear(reason)`, không xóa cache query vì chính query khôi phục đang chạy.
- Đăng nhập:
  - `useLogin`: login → `setAccessToken` → `me`. `me` lỗi thì `clear()`. Trang gọi `setSession` và `navigate(target)` trong `onSuccess`.
  - Nhánh `authenticated` của trang cũng chuyển tới cùng `target` (`state.from`, mặc định `/`), để hai lần chuyển hướng không lệch nhau. `state.from` chỉ nhận chuỗi bắt đầu bằng `/`.
  - Rule username có `whitespace: true`: ô chỉ có dấu cách coi như trống (schema trim rồi `min(1)` sẽ lỗi). Ô mật khẩu cũng có `maxLength` = `ADMIN_PASSWORD_MAX_LENGTH`.
- `navigation.ts`: ngoài `path`, `title`, `adminOnly`, thêm `section` (`main` / `stats` / `admin`) để dựng menu con "Thống kê" và nhóm "Admin" từ cùng một mảng. Thêm `pageForPath` (khớp trang cha gần nhất, để `/customers/123` sau này vẫn chọn "Khách hàng") và `submenuKeyForPath`.
- `admin-layout.tsx`: `openKeys` là state, được điều chỉnh ngay trong lúc render khi chuyển vào trang thuộc menu con (không `setState` trong effect, theo rule của `eslint-plugin-react-hooks` 7). Không dùng icon (không thêm `@ant-design/icons`), dùng "▾" như plan. Dropdown người dùng mở bằng click.
- Đăng xuất (lượt 2), theo cách dự phòng của Design Notes ("để store ghi nhận đăng xuất chủ động"):
  - Đã thử gợi ý chính (`navigate('/login')` trong `onSettled` của `logout.mutate`): test bắt buộc vẫn đỏ. `endSession()` ở `onSettled` của hook làm `RequireAuth` render `<Navigate state={{from}}>` và gỡ layout trước khi `onSettled` của `mutate` kịp chạy, nên callback đó không được gọi.
  - Cách dùng: `useLogout` gọi `signOutSession()` (`http.ts`: store `signOut()` + `queryClient.clear()`). `RequireAuth` thấy `anonymous` + `signedOut` thì render `<Navigate to="/login" replace />` không có `state.from`. Không phụ thuộc thứ tự render. Layout chỉ gọi `logout.mutate()`, không tự điều hướng.
  - Bị chặn (refresh bị từ chối, `ACCOUNT_DISABLED`, mở URL khi chưa đăng nhập) vẫn đi qua `clear()`, `signedOut: false`, nên vẫn giữ `state.from`.
- Component:
  - `DaysLeftTag`: `daysLeft < 0` hiện "Quá hạn N ngày" với mọi trạng thái. Plan chỉ nêu cho `EXPIRED`; với `LOCKED` / `DELETED` đã qua hạn, "Còn -3 ngày" sai nghĩa. Bảng màu và các dòng của Design Notes không đổi.
  - `customerColor`: `ACTIVE` với `daysLeft` null trả `green` (theo hợp đồng thì không xảy ra).
  - `DateTimeText`: chuỗi ngày không hợp lệ cũng hiện "—".
  - Nhãn trạng thái (`CUSTOMER_STATUS_LABELS`) và `daysLeftLabel` đặt trong `customer-color.ts`, để file `.tsx` chỉ export component (rule `react-refresh`).
- Test:
  - `setup-tests.ts` stub `matchMedia` và `ResizeObserver` (Dropdown của antd cần), gọi `resetAppState()` trước và sau mỗi test (store, `queryClient`, adapter mặc định báo "Request không mong đợi").
  - Ngoài danh sách của plan: `utils/api-error.test.ts`, `navigation.test.ts`. Test placeholder DatePicker nằm trong `components/date-time-text.test.tsx`.
- Lượt 2, test thêm:
  - `api/http.test.ts`: `GET /auth/me` và `POST /auth/change-password` (giả) gửi bằng token hết hạn nhận 401 → đúng một refresh → gửi lại bằng token mới → 200; thêm dòng `/auth/logout?from=menu` vào ca 401 trả nguyên trạng (so khớp bỏ query).
  - `layouts/admin-layout.test.tsx`: ADMIN đăng xuất ở `/settings`, STAFF đăng nhập → thấy "Dashboard", không có Result 403, không có tiêu đề "Cấu hình". Ca đăng xuất cũ kiểm tra thêm `signedOut: true`.
  - Kiểm thử đột biến (sửa tạm rồi khôi phục): đưa `isPublicAuthRequest` về `startsWith('/auth/')` làm đỏ 2 ca `/auth/me`, `/auth/change-password`; bỏ nhánh `signedOut` trong `RequireAuth` làm đỏ ca đăng xuất → STAFF.
- Kết quả kiểm thử (lượt 2):
  - `pnpm install --frozen-lockfile`: khớp lockfile.
  - `pnpm lint`, `pnpm typecheck`: xanh.
  - `pnpm test`: xanh (shared 34 test / 4 file; api 145 / 14 suite; admin 132 / 12 file).
  - `pnpm --filter admin build`: thành công. Vite cảnh báo chunk 1 MB (> 500 kB, chủ yếu antd), chưa tách code.
  - Không chạy `test:e2e`: story không có endpoint, không sửa `apps/api`.
  - Kiểm thử đột biến trên `http.ts` (sửa tạm rồi khôi phục), mỗi trường hợp đều làm test đỏ: bỏ single-flight (`??=` thành `=`); bỏ `endSession` khi refresh bị từ chối; bỏ loại trừ `/auth/*`; bỏ nhánh "token đã đổi thì gửi lại ngay".
- Kiểm tra thủ công:
  - `pnpm db:up`; build shared và api; `prisma migrate deploy` và `cli seed-admin` trên DB `postgres-test` (không đụng DB dev, không tạo `.env`); chạy api (`node dist/main.js`, biến môi trường truyền qua shell, cổng 3000) và `vite` (cổng 5173).
  - Qua proxy `http://localhost:5173/api/admin/auth`: login (username `"  ADMIN "`) trả 200 `{accessToken, expiresIn: 900}` và `Set-Cookie: refresh_token=…; Max-Age=604800; Path=/api/admin/auth; HttpOnly; Secure; SameSite=Strict`. Gửi lại cookie tới `/refresh` trả 200 và cookie mới. `GET /me` với Bearer (cả token login lẫn token refresh) trả đúng user. Sai mật khẩu 401 `INVALID_CREDENTIALS`; `me` không token 401 `UNAUTHORIZED`; logout 204.
  - Chrome headless (`--dump-dom`) mở `/customers` trên `vite` dev và `/orders` trên `vite preview` (bản build): cả hai về form đăng nhập ("Tên đăng nhập", "Mật khẩu"), tức app chạy được trong trình duyệt thật, cả bản dev lẫn bản build.
  - Đã dừng api, `vite`, `vite preview` và `pnpm db:down` (máy không có container nào trước khi kiểm tra).
  - Lượt 2 chạy lại cùng cách (api cổng 3000, `vite` cổng 5173, DB `postgres-test`, không tạo `.env`), kết quả giống lượt 1: login qua proxy 200 + `Set-Cookie … Path=/api/admin/auth; HttpOnly; Secure; SameSite=Strict`; refresh 200 + cookie mới; `me` 200 với cả hai token; `me` không token 401 `UNAUTHORIZED`; sai mật khẩu 401 `INVALID_CREDENTIALS`; logout 204; `vite` trả `index.html` cho `/settings`; log api không có dòng warn trở lên. Đã dừng api, `vite` và `pnpm db:down`.
  - Chưa kiểm tra bằng tay luồng đăng xuất → đăng nhập người khác trong trình duyệt thật (chỉ có test jsdom). Cách dùng cờ `signedOut` không phụ thuộc thứ tự render nên kết quả không đổi giữa jsdom và trình duyệt.
- Kiểm tra của phiên chính sau lượt 2:
  - Lần `pnpm test` đầu tiên có 1 test admin đỏ (`require-auth.test.tsx`, ca "refresh 401 on reload"). Chạy lại thì xanh.
  - Tái hiện bằng cách chạy 3 file test auth trong 6 tiến trình song song: 2/18 lần đỏ (`login-page.test.tsx`, "enters the admin shell"). `findByRole` hết hạn 1 giây mặc định khi DOM còn trống giữa lần chuyển trang. React Router chạy chuyển trang trong `startTransition` nên lần render bị chia nhỏ, và máy bận làm nó kéo dài.
  - Sửa: `setup-tests.ts` đặt `configure({ asyncUtilTimeout: 5000 })`. Sau khi sửa, cùng mức tải: 24/24 lần xanh. `pnpm lint`, `pnpm typecheck`, `pnpm test` (shared 34, api 145, admin 132), `pnpm --filter admin build`: xanh.
- Ghi chú cho ticket sau (`tickets.py note`):
  - 1.9: cấp `warnDays` thật cho `StatusTag` / `DaysLeftTag`, thay trang giữ chỗ `/settings`.
  - 1.6: gắn chuyển hướng `mustChangePassword` ở `require-auth.tsx`. Interceptor đã làm mới token cho `POST /auth/change-password`.
- Ghi lại cho PO (không sửa, ngoài phạm vi plan): `architecture.md` mục 4 vẫn ghi `auth/ # AuthProvider, …` và `layouts/AdminLayout.tsx`; thực tế không có `AuthProvider` (zustand thay) và tên file là kebab-case (`admin-layout.tsx`).

## Plan Change Log

### 2026-12-07 — Lượt review 1 → làm lại (bad_plan)

**Phát hiện gây ra việc sửa:** interceptor 401 bỏ qua mọi request có tiền tố `/auth/` (Design Notes cũ ghi "`/auth/*`").
- `GET /auth/me` và `POST /auth/change-password` (Story 1.6, `architecture.md` bảng API, dòng Auth) cần Bearer và có cùng tiền tố.
- Khi access token (15 phút) hết hạn, các request này nhận 401 nguyên trạng: không làm mới, không gửi lại, store vẫn `authenticated`.

**Đã sửa trong plan (ngoài `<intent-contract>`):**
- Design Notes, mục "Refresh một lần": chỉ loại trừ `PUBLIC_AUTH_PATHS` (`/auth/login`, `/auth/refresh`, `/auth/logout`).
- Design Notes, mục mới "Đăng xuất": đăng xuất chủ động về `/login` không mang `state.from`. Phát hiện `low` của cùng lượt: người đăng nhập sau bị đưa vào trang người trước. Đưa vào plan vì code được làm lại.
- Design Notes, nhãn `DaysLeftTag`: `daysLeft < 0` với mọi status → "Quá hạn N ngày". Chốt đúng hành vi lượt 1 đã làm, vì quy tắc cũ của plan cho ra "Còn -4 ngày".
- Tasks:
  - thêm task "Lượt 2";
  - task `http.ts`, `admin-layout.tsx` nêu rõ hai thay đổi;
  - thêm hai test bắt buộc: `/auth/me` hết hạn được làm mới; đăng xuất ở `/settings` rồi STAFF đăng nhập vào `/`.
- Các task được bỏ dấu `[x]` vì code đã revert.

**Trạng thái lỗi đã tránh:**
- Trang Đổi mật khẩu (1.6) báo "Bạn cần đăng nhập để tiếp tục." sau 15 phút dù phiên còn sống.
- Người dùng sau trên cùng máy bị đưa vào trang (và query) của người trước.

**KEEP (lượt 1 làm tốt, phải giữ khi làm lại):**
- Diff lượt 1 lưu ở `/private/tmp/claude-501/s/106508995335/scratchpad/story-1-5-attempt-1.patch` (ngoài repo). Đã kiểm tra `git apply --check` trên `baseline_revision`: áp được. Diff gồm `pnpm-lock.yaml`, không gồm file plan này.
- Áp lại diff đó, chạy `pnpm install`, rồi chỉ sửa ba điểm trên, thay vì viết lại.
- Giữ nguyên mọi phần khác:
  - `CustomerStatus`, `formatVnd` (NBSP, `RangeError`) và spec;
  - 5 thư viện ghim; `vn-time.ts`, `api-error.ts`;
  - store (gồm `clearEndReason`);
  - `refreshAccessToken` single-flight (không gắn lại token khi đã `anonymous`);
  - nhánh `ACCOUNT_DISABLED` (trừ `/auth/login`); không refresh khi store không có token;
  - `restoreSession` và `useRestoreSession` (`gcTime: 0`); `useLogin`, `useLogout`;
  - `RequireAuth`, `RequireRole`; `navigation.ts` (`PAGES` với `section`, `pageForPath`, `submenuKeyForPath`);
  - layout (`openKeys` chỉnh trong render), trang đăng nhập (`whitespace: true`, `maxLength` mật khẩu, `redirectTarget` chỉ nhận `/…`);
  - component và bảng màu; `test-utils.tsx` (`mockApi`, `resetAppState`); stub `matchMedia` và `ResizeObserver`;
  - toàn bộ 128 test admin, chỉ sửa ca `it.each(['/auth/login','/auth/refresh','/auth/logout'])` nếu cần, và thêm hai ca mới;
  - dòng `architecture.md` mục 3.

## Review Triage Log

### 2026-12-07 — Review pass
- verdicts: 4 findings — high 0, medium 1, low 3, false 0, maybe-false 0
- findings:
  - `[medium]` `[bad_plan]` `http.ts` loại trừ mọi `/auth/*` khỏi bước làm mới, kể cả endpoint cần Bearer (`/auth/me`, `/auth/change-password` của 1.6). Đã kiểm tra:
    - `isAuthRequest` dùng `startsWith('/auth/')`;
    - `architecture.md` xếp `change-password` cùng controller `admin/auth`;
    - hiện `/auth/me` chỉ được gọi ngay sau khi vừa có token, nên chưa lộ ra, nhưng Story 1.6 sẽ gặp.
    - Gốc ở Design Notes.
    - Sửa plan: chỉ loại trừ `PUBLIC_AUTH_PATHS`, thêm test.
  - `[low]` `[bad_plan]` Đăng xuất vẫn ghi `state.from`, người đăng nhập sau vào trang người trước. Đã kiểm tra: `endSession` → `RequireAuth` render `<Navigate state={{from}}>` với path hiện tại → `LoginPage` `navigate(target)`. Gặp được khi dùng chung máy; cách sửa là một lệnh điều hướng. Sửa plan: mục "Đăng xuất" và test ADMIN `/settings` → STAFF vào `/`.
  - `[low]` `[reject]` Race phiên cũ / phiên mới trong `refreshAccessToken` và nhánh gửi lại: gửi lại sau đăng xuất, ghi đè token người mới, gửi lại bằng token người khác. Lý do không đáng sửa:
    - (a) bản gửi lại mang token cũ đã bị 401, nên nhận 401 lần nữa, không có tác hại;
    - (b) và (c) cần một request hoặc refresh treo suốt lúc người dùng đăng xuất và gõ đăng nhập tài khoản khác (vài giây), rất khó gặp khi dùng hằng ngày;
    - cách sửa phải thêm bộ đếm phiên cùng các nhánh kiểm tra (state mới), không phải sửa trực tiếp.
  - `[low]` `[bad_plan]` `daysLeftLabel` lệch Design Notes: "Quá hạn N ngày" cho mọi status khi `daysLeft < 0`. Đã kiểm tra: code lệch plan thật, nhưng quy tắc của plan cho ra "Còn -4 ngày" với khách khóa hoặc xóa đã qua hạn. Lỗi ở plan, đã ghi ở Implementation Notes nhưng chưa vào plan. Sửa plan: Design Notes chốt quy tắc của code. Code giữ nguyên khi làm lại.

### 2026-12-07 — Review pass (lượt 2, sau khi làm lại)
- verdicts: 1 findings — high 0, medium 1, low 0, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `login-page.tsx` `redirectTarget` nhận mọi `state.from` bắt đầu bằng `/`, kể cả `//customers/123` và `/\…`. Giá trị này đến từ `RequireAuth` khi URL là `https://host//customers/123`. Sau khi đăng nhập, `navigate(target)` và `<Navigate to={target}>` làm react-router 8 ném "External navigation is not allowed" (`validateNavigationTarget`, chế độ `reject`), app thành trang trắng.
    - Đã tái hiện bằng test tạm: `renderApp('//customers/123')` → refresh 401 → đăng nhập → lỗi không bắt được, không hiện khung. Test tạm đã xóa.
    - Đã sửa (subagent lượt 2): `redirectTarget` loại thêm tiền tố `//` và `/\`, về `/`. Thêm test "goes to the Dashboard after login when the blocked page was //customers/123" trong `login-page.test.tsx`.
    - Kiểm thử đột biến: bỏ điều kiện `//` thì test đỏ.
    - Kiểm tra lại toàn bộ: `pnpm lint`, `pnpm typecheck`, `pnpm test` (shared 34, api 145, admin 133), `pnpm --filter admin build`: xanh.

## Design Notes

**Store** (`auth-store.ts`):
```ts
type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';
interface AuthState {
  status: AuthStatus; accessToken: string | null; me: AdminMe | null;
  endReason: ErrorCode | null;            // để /login hiện lý do khi bị đẩy ra (chỉ ACCOUNT_DISABLED)
  setAccessToken(t: string): void; setSession(t: string, me: AdminMe): void; clear(reason?: ErrorCode): void;
}
```
- Bắt đầu ở `unknown`. Chỉ `RequireAuth` gọi restore khi `unknown`. Restore lỗi hoặc phiên kết thúc → `anonymous`, `RequireAuth` chuyển hướng ngay, không gọi refresh lần nữa.
- Không cần `AuthProvider` (context). Store zustand thay vai trò đó (architecture mục 3: zustand lưu người dùng).

**Refresh một lần** (`http.ts`):
```ts
let refreshing: Promise<string> | null = null;
export function refreshAccessToken() {
  refreshing ??= http.post<AdminTokenResponse>('/auth/refresh', undefined, { skipAuthRefresh: true })
    .then(r => { useAuthStore.getState().setAccessToken(r.data.accessToken); return r.data.accessToken; })
    .finally(() => { refreshing = null; });
  return refreshing;
}
```
Interceptor 401 chỉ chạy khi request chưa có cờ `retried` và không thuộc `PUBLIC_AUTH_PATHS`:
- `PUBLIC_AUTH_PATHS` = `/auth/login`, `/auth/refresh`, `/auth/logout` (so khớp đúng path, bỏ query).
- Không loại trừ cả tiền tố `/auth/`. `GET /auth/me` và `POST /auth/change-password` (Story 1.6) cùng tiền tố nhưng cần Bearer. Loại trừ chúng thì sau 15 phút trang Đổi mật khẩu sẽ nhận 401 mà không được làm mới.

Các nhánh:
- Token gửi đi khác token hiện tại → gửi lại ngay.
- Ngược lại → `await refreshAccessToken()` rồi gửi lại (đặt `retried`).
- Refresh lỗi 401 / 403 → `endSession()`, reject.
- Refresh lỗi khác → reject lỗi đó, giữ phiên. Backend cũng giữ cookie khi 5xx để không đăng xuất oan.

Response 403 có code `ACCOUNT_DISABLED` ở endpoint không phải `/auth/login` → `endSession('ACCOUNT_DISABLED')`. Cờ riêng (`skipAuthRefresh`, `retried`) khai báo bằng module augmentation của `axios`, không dùng `any`.

**Đăng nhập** (`login-page.tsx`):
- Card giữa màn hình: tiêu đề "Đăng nhập", phụ đề "License Admin".
- Form dọc:
  - "Tên đăng nhập": Input `autoFocus`, `autoComplete="username"`, `maxLength` = hằng shared;
  - "Mật khẩu": `Input.Password`, `autoComplete="current-password"`;
  - nút chính "Đăng nhập", full width, `loading` khi đang gửi.
- Rule `required` với thông điệp ở Matrix. Khi submit, đưa giá trị qua `adminLoginSchema.parse` (cùng schema với backend) rồi gọi `useLogin`.
- Lỗi hiện bằng `Alert type="error"` trên form, nội dung `apiErrorMessage`. Nếu store có `endReason` thì hiện thông điệp đó, gửi lại thì xóa.
- Thành công: `setSession`, `navigate(from ?? '/', {replace:true})`.

**Đăng xuất** (`admin-layout.tsx`):
- Đăng xuất chủ động về `/login` không mang `state.from`. Lần đăng nhập sau, có thể là người khác trên cùng máy, vào `/`, không vào trang người trước đang mở.
- `state.from` chỉ dành cho lúc bị chặn: phiên hết hạn, refresh bị từ chối, mở URL khi chưa đăng nhập.
- Gợi ý: trong `onSettled` của `logout.mutate(...)` ở layout, gọi `navigate('/login', { replace: true })`, cùng lượt với `endSession()` của `useLogout`. Nếu `RequireAuth` vẫn kịp render `<Navigate state={{from}}>` trước, thì đổi cách: điều hướng trước rồi mới `endSession()`, hoặc để store ghi nhận đăng xuất chủ động. Test bắt buộc ở Tasks quyết định cách nào đúng.

**Menu** (`navigation.ts`), theo UX mục 2:

| Nhóm | Mục (path) |
|---|---|
| Chính | Dashboard `/` · Khách hàng `/customers` · Đơn hàng `/orders` · Lịch hết hạn `/expiry` · Thống kê ▸ (Doanh thu `/stats/revenue`, Sử dụng `/stats/usage`, Đăng nhập `/stats/logins`, Tài khoản `/stats/accounts`, Hoa hồng `/stats/commission`) · Thông báo app `/announcements` |
| Admin (`type: 'group'`, nhãn "Admin", chỉ ADMIN) | Nhân viên `/staff` · Gói & giá `/plans` · Mã giảm giá `/discounts` · Phiên bản app `/app-versions` · Nhật ký `/audit` · Thùng rác `/trash` · Cấu hình `/settings` |

- STAFF: nhóm Chính, thêm "Thùng rác" ở cuối. UX: nhân viên thấy Thùng rác (khách của mình).
- `adminOnly` gồm `/staff`, `/plans`, `/discounts`, `/app-versions`, `/audit`, `/settings`. `/trash` và `/stats/commission` mở cho mọi vai trò.
- Story sau thay `element` giữ chỗ của route bằng trang thật, không đổi path.

**Màu** (`customer-color.ts`): `customerColor(status, daysLeft, warnDays)`. `status` và `daysLeft` lấy từ server (`GET /customers` trả cả hai, epics 2.4). Frontend không tự tính `daysLeft`. Hai Tag dùng chung hàm này nên cùng một khách luôn cùng màu (UX mục 1 nguyên tắc 2).

| status | daysLeft (warnDays=2) | Màu antd | Nhãn StatusTag | Nhãn DaysLeftTag |
|---|---|---|---|---|
| EXPIRED | −3 | `red` | Hết hạn | Quá hạn 3 ngày |
| LOCKED | 30 | `red` | Bị khóa | Còn 30 ngày |
| EXPIRING_SOON | 2 / 0 | `orange` | Sắp hết hạn (+ Tag `blue` "Dùng thử" nếu `isTrial`) | Còn 2 ngày / Hết hạn hôm nay |
| ACTIVE | ≤ warnDays | `orange` | Đang hoạt động | Còn N ngày |
| ACTIVE | 3 hoặc 7 | `gold` | Đang hoạt động | Còn N ngày |
| ACTIVE | 8 | `green` | Đang hoạt động | Còn 8 ngày |
| TRIAL | 10 | `blue` | Dùng thử | Còn 10 ngày |
| PENDING_PAYMENT | null | `default` | Chờ thanh toán | Chưa kích hoạt |
| DELETED | 15 | `default` | Đã xóa | Còn 15 ngày |

- Nhãn `DaysLeftTag`:
  - `daysLeft` null → "Chưa kích hoạt";
  - `daysLeft < 0`, mọi status → "Quá hạn N ngày", với N = `-daysLeft`. Khách `LOCKED` / `DELETED` đã qua hạn không hiện "Còn -3 ngày";
  - status `EXPIRED` và `daysLeft >= 0` → "Hết hạn";
  - `daysLeft === 0` → "Hết hạn hôm nay";
  - còn lại → "Còn N ngày".
- Màu vàng dùng preset `gold`, vì `yellow` của antd khó đọc trên nền sáng.
- `warnDays` là prop bắt buộc. Story 1.9 truyền giá trị thật từ `GET /settings/public`.

**`formatVnd`** tự nhóm nghìn bằng dấu chấm, không dùng `Intl`, để kết quả không phụ thuộc ICU. Dấu cách trước `₫` là NBSP để số tiền không bị xuống dòng. Testing Library chuẩn hóa khoảng trắng, nên `getByText('1.250.000 ₫')` vẫn khớp.

## Verification

**Commands:**
- `pnpm install --frozen-lockfile` (sau khi đã cập nhật lockfile) -- expected: khớp lockfile.
- `pnpm --filter @license-system/shared test && pnpm --filter admin test` -- expected: xanh, có test của mọi AC.
- `pnpm lint && pnpm typecheck && pnpm test` -- expected: xanh.
- `pnpm --filter admin build` -- expected: build Vite thành công.

**Manual checks:**
- Chạy `pnpm db:up`, api (`pnpm --filter api dev`) và admin (`pnpm --filter admin dev`). Dùng curl qua proxy Vite `http://localhost:5173/api/admin/auth/login` với tài khoản Admin (CLI `reset-admin-password` nếu cần):
  - login trả 200 và `Set-Cookie: refresh_token=…; Path=/api/admin/auth`;
  - gửi lại cookie tới `/api/admin/auth/refresh` → 200;
  - `GET /api/admin/auth/me` với Bearer → đúng user.
- Ghi kết quả vào Implementation Notes. Tắt tiến trình nền bằng `kill <PID>` khi xong.

## Auto Run Result

Status: built

**Đã làm:**
- Khung web admin đầu tiên:
  - trang `/login` hiện thông điệp lỗi theo mã;
  - axios `http` tự làm mới phiên một lần cho mọi 401 đồng thời, gửi lại request, kết thúc phiên khi refresh bị từ chối hoặc khi gặp `ACCOUNT_DISABLED`;
  - khôi phục phiên khi F5;
  - `AdminLayout` có sidebar theo vai trò, `RequireAuth`, `RequireRole` (403 cho STAFF ở trang Admin);
  - trang giữ chỗ cho mọi menu, 404, đăng xuất.
- Tiếng Việt và giờ VN: antd `vi_VN`, dayjs `Asia/Ho_Chi_Minh`.
- Component dùng chung: `Money`, `DateTimeText`, `StatusTag`, `DaysLeftTag`, một bảng màu chung theo UX mục 1.
- Shared: thêm `CustomerStatus` và `formatVnd`.

**File thay đổi:**
- `packages/shared/src/enums.ts`, `money.ts`, `index.ts` (+ spec): enum trạng thái hiển thị của khách, `formatVnd` (NBSP, `RangeError`).
- `apps/admin/package.json`, `pnpm-lock.yaml`: react-router 8.5.3, @tanstack/react-query 5.108.6, axios 1.22.0, dayjs 1.11.23, zustand 5.1.0 (ghim chính xác).
- `apps/admin/src/api/`: `http.ts` (interceptor, refresh single-flight, `endSession`, `signOutSession`), `admin-auth.ts` (hàm và hook đăng nhập / đăng xuất / khôi phục), `query-client.ts`.
- `apps/admin/src/auth/`: `auth-store.ts` (zustand: status, token, me, `endReason`, `signedOut`), `require-auth.tsx`, `require-role.tsx`.
- `apps/admin/src/navigation.ts`: `PAGES`, nguồn duy nhất cho route và menu.
- `apps/admin/src/router.tsx`, `App.tsx`, `app-providers.tsx`.
- `apps/admin/src/layouts/admin-layout.tsx`: header, sidebar, đăng xuất.
- `apps/admin/src/pages/`: `login/login-page.tsx`, `placeholder/placeholder-page.tsx`, `not-found/not-found-page.tsx`.
- `apps/admin/src/components/`: `money.tsx`, `date-time-text.tsx`, `customer-color.ts`, `status-tag.tsx`, `days-left-tag.tsx`.
- `apps/admin/src/hooks/use-me.ts`.
- `apps/admin/src/utils/`: `vn-time.ts`, `api-error.ts`.
- Test: `test-utils.tsx` (`renderApp`, `mockApi`, `resetAppState`), `setup-tests.ts` (stub `matchMedia` / `ResizeObserver`, `asyncUtilTimeout` 5 giây), 12 file test admin (133 test).
- `docs/planning/architecture.md` mục 3: thêm dòng phiên bản Story 1.5.

**Review (quick, 2 lượt):**
- Lượt 1: 4 phát hiện.
  - 1 medium và 2 low → `bad_plan`, làm lại một vòng: chỉ loại trừ ba endpoint auth công khai khỏi bước refresh; đăng xuất không mang `state.from`; chốt nhãn "Quá hạn N ngày" vào plan.
  - 1 low bị bác: race phiên cũ / phiên mới, cần request treo nhiều giây qua đăng xuất và đăng nhập; cách sửa phải thêm state.
- Lượt 2: 1 phát hiện medium → patch: `redirectTarget` loại `//` và `/\`, để không trắng trang sau đăng nhập.
- Patch theo mức: high 0, medium 1, low 0. Deferred: không có.
- Đề nghị review thêm: `false` (lượt 2 chỉ patch 1 mục medium).

**Kiểm tra:**
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`: xanh.
- `pnpm test`: xanh (shared 34, api 145, admin 133).
- `pnpm --filter admin build`: thành công. Vite cảnh báo chunk 1 MB, chủ yếu antd.
- Matrix: mọi dòng có test đã chạy và đạt.
- Test chập chờn do hết hạn chờ khi máy bận: đã sửa bằng `asyncUtilTimeout`, chạy 24/24 lần xanh dưới tải.
- Thủ công qua proxy Vite với api thật (DB `postgres-test`):
  - login 200 kèm cookie `refresh_token` HttpOnly / Secure / SameSite=Strict / Path=`/api/admin/auth`;
  - refresh 200; `me` 200; sai mật khẩu 401; logout 204.
- Chrome headless: app dev và bản build đều chuyển về form đăng nhập.
- Không chạy `test:e2e`: story không có endpoint, không sửa `apps/api`.

**Rủi ro còn lại:**
- Chưa ai bấm thử trong trình duyệt thật: luồng đăng nhập, đăng xuất rồi người khác đăng nhập, cookie `Secure` trên `http://localhost` (Safari). Hiện chỉ có test jsdom và curl.
- Race phiên cũ / phiên mới đã bác (xem Review Triage Log).
- Bundle admin khoảng 1 MB, chưa tách code.
- Cho PO: `architecture.md` mục 4 vẫn ghi `AuthProvider` và `layouts/AdminLayout.tsx`, thực tế là store zustand và tên file kebab-case.
- `warnDays` đang là prop. Story 1.9 phải truyền giá trị thật từ `GET /settings/public`.
- `CustomerStatus` đã có trong shared. Story 2.1 dùng lại cho `customerStatus()`.
