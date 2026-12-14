/**
 * Khẳng định bằng kiểu (chạy khi `pnpm typecheck`, qua `tsconfig.compat.json`): kiểu của thư viện và
 * thứ tự khóa payload của server giả bằng đúng kiểu của `packages/shared`, tức của api thật. Chỉ
 * `import type`, nên thư viện không phụ thuộc `packages/shared` lúc chạy. Đổi kiểu ở shared mà
 * không cập nhật `src/types.ts` thì typecheck đỏ.
 */
import type {
  ClientAccount as SharedClientAccount,
  ClientDeviceSummary as SharedClientDeviceSummary,
  ClientLoginResponse as SharedClientLoginResponse,
  ClientMeta as SharedClientMeta,
  ClientRenewalInfo as SharedClientRenewalInfo,
  LICENSE_PAYLOAD_KEYS,
  LicenseAnnouncement as SharedLicenseAnnouncement,
  LicenseEnvelope as SharedLicenseEnvelope,
  LicenseLoginRejectionStatus as SharedLicenseLoginRejectionStatus,
  LicensePayloadV1 as SharedLicensePayloadV1,
  LicenseStatus as SharedLicenseStatus,
  LicenseUpdateInfo as SharedLicenseUpdateInfo,
} from '@license-system/shared';
import type { CHECK_STATUSES } from '../src/envelope.ts';
import type {
  ClientAccount,
  ClientDeviceSummary,
  ClientLoginResponse,
  ClientMeta,
  ClientRenewalInfo,
  LicenseAnnouncement,
  LicenseEnvelope,
  LicenseLoginRejectionStatus,
  LicensePayloadV1,
  LicenseStatus,
  LicenseUpdateInfo,
} from '../src/types.ts';
import type { PAYLOAD_KEYS } from './support/envelope-factory.ts';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

export type ApiCompatChecks = [
  Expect<Equal<LicenseStatus, SharedLicenseStatus>>,
  Expect<Equal<LicenseLoginRejectionStatus, SharedLicenseLoginRejectionStatus>>,
  Expect<Equal<LicenseEnvelope, SharedLicenseEnvelope>>,
  Expect<Equal<LicenseUpdateInfo, SharedLicenseUpdateInfo>>,
  Expect<Equal<LicenseAnnouncement, SharedLicenseAnnouncement>>,
  Expect<Equal<LicensePayloadV1, SharedLicensePayloadV1>>,
  Expect<Equal<ClientDeviceSummary, SharedClientDeviceSummary>>,
  Expect<Equal<ClientLoginResponse, SharedClientLoginResponse>>,
  Expect<Equal<ClientAccount, SharedClientAccount>>,
  Expect<Equal<ClientRenewalInfo, SharedClientRenewalInfo>>,
  Expect<Equal<ClientMeta, SharedClientMeta>>,
  // Server giả dựng payload đúng thứ tự khóa của api (thứ tự khóa của JSON được ký).
  Expect<Equal<typeof PAYLOAD_KEYS, typeof LICENSE_PAYLOAD_KEYS>>,
  // Tập trạng thái của check / heartbeat là mọi trạng thái trừ hai mã chỉ có ở lỗi đăng nhập.
  Expect<
    Equal<
      (typeof CHECK_STATUSES)[number],
      Exclude<SharedLicenseStatus, 'DEVICE_LIMIT' | 'TRIAL_USED_ON_DEVICE'>
    >
  >,
];
