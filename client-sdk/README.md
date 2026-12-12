# client-sdk

Tài liệu giao thức license và client tham chiếu cho phần mềm "AI Video Factory" (Story 4.1).

- `PROTOCOL.md`: bản sao nguyên văn mục 7.2 và 8 của `docs/planning/architecture.md` (endpoint,
  envelope ký Ed25519, quản lý khóa, giả mã license gate, dấu vân tay, bảng mã). Sửa
  `architecture.md` trước rồi chép lại; test `protocol-sync` báo đỏ khi hai bản khác nhau.
- `reference-ts/`: package `@license-system/client-reference`, thư viện TypeScript `LicenseClient`
  hiện thực đúng thuật toán 8.3 (login, gate, heartbeat, offline grace, chống chỉnh giờ, chặn
  phản hồi không xác minh được). Story 4.2, 4.3 port thư viện này vào app; Story 7.4 dùng nó làm
  client tham chiếu khi nghiệm thu.
- `test-vectors/gate-vectors.json`: kịch bản TCCN 5–10 (offline, chỉnh giờ, phản hồi sai, lỗi
  mạng) dạng dữ liệu, để app chạy lại cùng bộ vector bằng ngôn ngữ của mình. Ngữ nghĩa từng trường
  nằm ở `note` trong file.

## Dùng thư viện

Lõi (`src/`, trừ `file-store.ts`) chỉ dùng API chuẩn web (`fetch`, `crypto.getRandomValues`,
`TextEncoder`, `atob` / `btoa`, `AbortController`) và `@noble/ed25519`, `@noble/hashes`, không
phụ thuộc `packages/shared` hay `apps/api` lúc chạy.

```ts
import { LicenseClient, MemoryStore } from '@license-system/client-reference';

const client = new LicenseClient({
  apiUrl: 'https://license.example.com/api/client',
  publicKeys: { k1: '<base64 32 byte>', k2: '<khóa dự phòng>' },
  store: new MemoryStore(), // app thật: Keychain / DPAPI… theo interface SecureStore
  machineId: () => readMachineId(), // ví dụ IOPlatformUUID; chỉ dùng để băm
  appSalt: '<salt riêng của app>',
  appVersion: '1.0.0',
  deviceName: 'MacBook của Lan',
  os: 'macOS 15.2',
});

client.onStateChange((state) => render(state)); // loginRequired, mustChangePassword, open, …
await client.login(username, password);
const state = await client.gate();
if (state.type === 'open') await client.startHeartbeat();
```

Trạng thái phát ra: `loginRequired` (kèm mã khi do 401), `mustChangePassword`, `open` (kèm
`offline`, `remainingMs`, `warn`, `daysLeft`, `expiresAt`, `update`, `announcements`),
`updateRequired`, `expired`, `locked`, `noConnection` (`NETWORK`, `OFFLINE_EXPIRED`,
`CLOCK_TAMPERED`, `INVALID_RESPONSE`). Lỗi mạng, hết thời gian chờ, `5xx`, `429` dùng offline
grace; `400`, `404`, `403` khác `MUST_CHANGE_PASSWORD` và mọi phản hồi không xác minh được thì
không. Đồng hồ, bộ hẹn giờ, `fetch`, nguồn ngẫu nhiên truyền qua constructor để test thay được.

## Chạy

Từ gốc repo:

```sh
pnpm --filter @license-system/client-reference test       # Vitest, TZ=UTC
pnpm --filter @license-system/client-reference typecheck  # gồm cả kiểm kiểu khớp packages/shared
pnpm --filter @license-system/client-reference vectors    # sinh lại test-vectors/gate-vectors.json
```

`vectors` sinh cặp khóa mới mỗi lần, nên chỉ khóa công khai và envelope trong file vector đổi;
chạy lại `test` sau khi sinh. File vector và `PROTOCOL.md` không qua Prettier (file sinh / bản
sao nguyên văn).

### Smoke với api thật

Cần api đang chạy (`pnpm dev`, hoặc bản build) và một khách tạo trên web admin. Khóa công khai
lấy từ `pnpm --filter api cli generate-keys` (in khi sinh khóa) hoặc trang Cấu hình.

```sh
LICENSE_API_URL=http://localhost:3000/api/client \
LICENSE_KID=k1 \
LICENSE_PUBLIC_KEY='<base64 32 byte>' \
LICENSE_USERNAME=khach01 \
LICENSE_PASSWORD='<mật khẩu tạm>' \
LICENSE_NEW_PASSWORD='<mật khẩu mới, ít nhất 8 ký tự>' \
LICENSE_STORE_PATH=/tmp/license-smoke.json \
pnpm --filter @license-system/client-reference smoke
```

Script chạy login → (đổi mật khẩu nếu bị buộc) → gate → một heartbeat (chu kỳ rút còn 1 giây) →
account → renewal-info → meta → logout, in từng trạng thái, không in token hay mật khẩu.

### Thử offline và chỉnh giờ thủ công

Kiểm thử thủ công (architecture mục 13, hàng "Thủ công"), ghi kết quả vào Implementation Notes
của story:

1. Bỏ bước logout (hoặc đăng nhập bằng một script nhỏ dùng `FileStore`), gate một lần khi api
   chạy, rồi dừng api: gate kế tiếp phải phát `open` offline với thời gian còn lại, thử lại mỗi
   60 giây; bật api lại thì về `open` online.
2. Khi api đang dừng, chỉnh giờ hệ thống lùi hơn 5 phút so với lần check cuối (cần quyền quản trị
   máy): gate phải phát `noConnection CLOCK_TAMPERED`. Trong cùng một lần chạy, chỉnh giờ tiến
   hoặc lùi hơn 5 phút cũng phải bị phát hiện.
3. Sửa một ký tự của `envelope` trong file store rồi gate khi mất mạng: không được mở app.
