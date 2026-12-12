/**
 * Chạy thử `LicenseClient` với api thật (dev): login → (nếu bị buộc đổi mật khẩu: gate phát
 * `mustChangePassword` → `changePassword`) → gate → một heartbeat (chu kỳ rút còn 1 giây) →
 * `getAccount` → `getRenewalInfo` → `getMeta` → logout. In từng trạng thái; không in token hay
 * mật khẩu.
 *
 * Chạy: `pnpm --filter @license-system/client-reference smoke` với các biến môi trường:
 * - `LICENSE_API_URL`: gốc Client API, ví dụ `http://localhost:3000/api/client`.
 * - `LICENSE_KID`, `LICENSE_PUBLIC_KEY`: kid và khóa công khai (base64 32 byte) do
 *   `pnpm --filter api cli generate-keys` in ra (hoặc trang Cấu hình của web admin).
 * - `LICENSE_USERNAME`, `LICENSE_PASSWORD`: tài khoản khách tạo trên web admin.
 * - `LICENSE_NEW_PASSWORD`: mật khẩu mới khi khách đang bị buộc đổi (khách mới tạo).
 * - `LICENSE_STORE_PATH` (tùy chọn): file `FileStore`; không đặt thì dùng `MemoryStore`.
 */
import { hostname, platform, release } from 'node:os';
import { FileStore } from '../src/file-store.ts';
import { LicenseClient, LicenseClientError, MemoryStore } from '../src/index.ts';
import type { LicenseState, SecureStore, Timers } from '../src/index.ts';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    console.error(`Thiếu biến môi trường ${name}.`);
    process.exit(2);
  }
  return value;
}

const apiUrl = requireEnv('LICENSE_API_URL');
const kid = requireEnv('LICENSE_KID');
const publicKey = requireEnv('LICENSE_PUBLIC_KEY');
const username = requireEnv('LICENSE_USERNAME');
const password = requireEnv('LICENSE_PASSWORD');
const storePath = process.env.LICENSE_STORE_PATH;
const store: SecureStore = storePath ? new FileStore(storePath) : new MemoryStore();

/** Hẹn giờ thật, nhưng chu kỳ heartbeat / thử lại (từ 60 giây trở lên) rút còn 1 giây. */
const timers: Timers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms >= 60_000 ? 1_000 : ms),
  clearTimeout: (handle) => clearTimeout(handle as Parameters<typeof clearTimeout>[0]),
};

/** `fetch` thật, in method, đường dẫn và mã trả về (không in header hay body). */
const loggingFetch: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const response = await fetch(input, init);
  console.log(`  [http] ${init?.method ?? 'GET'} ${url.pathname} → ${response.status}`);
  return response;
};

const client = new LicenseClient({
  apiUrl,
  publicKeys: { [kid]: publicKey },
  store,
  machineId: () => `dev-smoke:${hostname()}`,
  appSalt: 'license-system-dev-smoke:',
  appVersion: '1.0.0',
  deviceName: `${hostname()} (smoke)`,
  os: `${platform()} ${release()}`,
  fetch: loggingFetch,
  timers,
});

function describeState(state: LicenseState): string {
  switch (state.type) {
    case 'open':
      return `open ${state.status} offline=${state.offline} remainingMs=${state.remainingMs} warn=${state.warn} daysLeft=${state.daysLeft} expiresAt=${state.expiresAt} heartbeatSec=${state.heartbeatSec} update.available=${state.update.available} announcements=${state.announcements.length}`;
    case 'loginRequired':
      return `loginRequired code=${state.code}`;
    case 'noConnection':
      return `noConnection reason=${state.reason}`;
    case 'expired':
      return `expired ${state.status} expiresAt=${state.expiresAt}`;
    case 'locked':
      return `locked ${state.status} reason=${state.reason}`;
    case 'updateRequired':
      return `updateRequired min=${state.update.min}`;
    case 'mustChangePassword':
      return 'mustChangePassword';
  }
}

const states: LicenseState[] = [];
let onNextState: ((state: LicenseState) => void) | null = null;
client.onStateChange((state) => {
  states.push(state);
  console.log(`  [state] ${describeState(state)}`);
  onNextState?.(state);
});

function nextState(timeoutMs: number): Promise<LicenseState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Không nhận được trạng thái heartbeat')),
      timeoutMs,
    );
    onNextState = (state) => {
      clearTimeout(timer);
      onNextState = null;
      resolve(state);
    };
  });
}

function check(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

async function main(): Promise<void> {
  console.log(`Smoke với ${apiUrl} (kid ${kid}, store ${storePath ?? 'MemoryStore'})`);

  console.log('1. login');
  const login = await client.login(username, password);
  console.log(
    `  mustChangePassword=${login.mustChangePassword} state=${describeState(login.state)}`,
  );

  if (login.mustChangePassword) {
    console.log('1b. gate khi bị buộc đổi mật khẩu');
    const forced = await client.gate();
    check(
      forced.type === 'mustChangePassword',
      `gate phải phát mustChangePassword, nhận ${forced.type}`,
    );
    console.log('1c. changePassword');
    await client.changePassword({ newPassword: requireEnv('LICENSE_NEW_PASSWORD') });
  }

  console.log('2. gate');
  const gate = await client.gate();
  check(gate.type === 'open', `gate phải phát open, nhận ${gate.type}`);

  console.log('3. heartbeat (chu kỳ rút còn 1 giây)');
  const heartbeat = nextState(15_000);
  await client.startHeartbeat();
  const afterHeartbeat = await heartbeat;
  client.stopHeartbeat();
  check(afterHeartbeat.type === 'open', `heartbeat phải phát open, nhận ${afterHeartbeat.type}`);

  console.log('4. getAccount');
  const account = await client.getAccount();
  console.log(
    `  code=${account.code} status=${account.status} planName=${account.planName} expiresAt=${account.expiresAt} daysLeft=${account.daysLeft} devices=${account.devices.used}/${account.devices.max} renewals=${account.renewals.length}`,
  );

  console.log('5. getRenewalInfo');
  const renewal = await client.getRenewalInfo();
  console.log(
    `  plans=${renewal.plans.length} bank=${renewal.bank === null ? 'null' : renewal.bank.bankName} transferContent=${renewal.transferContent} defaultPlanId=${renewal.defaultPlanId} qr=${renewal.qrPngBase64 === null ? 'null' : 'có'}`,
  );

  console.log('6. getMeta');
  const meta = await client.getMeta();
  console.log(
    `  companyName=${meta.companyName} supportPhone=${meta.supportPhone} logoUrl=${meta.logoUrl}`,
  );

  console.log('7. logout');
  await client.logout();
  check(states.at(-1)?.type === 'loginRequired', 'logout phải phát loginRequired');
  check((await store.get('sessionToken')) === null, 'logout phải xóa token');

  console.log('Smoke OK');
}

main().catch((error: unknown) => {
  client.stopHeartbeat();
  if (error instanceof LicenseClientError) {
    console.error(`Smoke lỗi: ${error.code} (HTTP ${error.status}) ${error.message}`);
  } else {
    console.error(`Smoke lỗi: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(1);
});
