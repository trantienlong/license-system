import { LicenseClient } from '../../src/license-client.ts';
import { MemoryStore, type SecureStore } from '../../src/store.ts';
import type { LicenseEnvelope, LicenseState } from '../../src/types.ts';
import {
  type PayloadFields,
  type SigningKey,
  buildPayload,
  createSigningKey,
  fingerprintFor,
  iso,
  signPayload,
} from './envelope-factory.ts';
import { FakeClock } from './fake-clock.ts';
import { API_URL, FakeServer } from './fake-server.ts';

/** Khóa `k1` (server giả ký) và `k2` (dự phòng), sinh mới trong bộ nhớ mỗi lần chạy test. */
export const k1 = createSigningKey('k1');
export const k2 = createSigningKey('k2');
/** Khóa không nhúng trong app. */
export const k3 = createSigningKey('k3');
export const PUBLIC_KEYS = { k1: k1.publicKey, k2: k2.publicKey };

export const APP_SALT = 'avf-test-salt:';
export const RAW_ID = 'TEST-IOPLATFORMUUID-0001';
export const FINGERPRINT = fingerprintFor(APP_SALT, RAW_ID);
export const APP_VERSION = '1.0.0';
export const DEVICE_NAME = 'MacBook test';
export const OS = 'macOS 15.2';
/** Mốc T của các test: 2026-12-13 10:00 giờ VN. */
export const T0 = Date.parse('2026-12-13T03:00:00.000Z');
export const MONO0 = 5_000_000;
/** Nonce của envelope đã lưu từ lần check trước. */
export const STORED_NONCE = 'c3RvcmVkLW5vbmNlLTAwMQ';
export const TOKEN = 'session-token-1';

/** Envelope đã lưu (đúng máy này) ký bằng `key`. */
export function storedEnvelope(
  fields: Partial<PayloadFields> = {},
  key: SigningKey = k1,
): LicenseEnvelope {
  return signPayload(
    key,
    buildPayload({
      status: 'ACTIVE',
      nonce: STORED_NONCE,
      fingerprint: FINGERPRINT,
      serverTime: iso(T0),
      ...fields,
    }),
  );
}

/** Ba khóa của store sau một lần check thành công lúc `serverTime`. */
export function loggedInStore(envelope: LicenseEnvelope | null = storedEnvelope()) {
  return {
    sessionToken: TOKEN,
    envelope: envelope === null ? null : JSON.stringify(envelope),
    lastServerTime: envelope === null ? null : iso(T0),
  };
}

export interface Harness {
  clock: FakeClock;
  server: FakeServer;
  store: SecureStore;
  client: LicenseClient;
  /** Mọi trạng thái `onStateChange` đã phát. */
  states: LicenseState[];
}

/** Client + store + server giả + đồng hồ giả dùng chung cho các test. */
export function createHarness(
  options: {
    store?: SecureStore;
    initial?: Readonly<Record<string, string | null>>;
    wall?: number;
    mono?: number;
    requestTimeoutMs?: number;
  } = {},
): Harness {
  const clock = new FakeClock({ wall: options.wall ?? T0, mono: options.mono ?? MONO0 });
  const server = new FakeServer({ now: clock.now });
  const store = options.store ?? new MemoryStore(options.initial ?? {});
  const client = createClient(store, clock, server, options.requestTimeoutMs);
  const states: LicenseState[] = [];
  client.onStateChange((state) => states.push(state));
  return { clock, server, store, client, states };
}

/** Một `LicenseClient` mới (mô phỏng mở lại app) trên cùng store, đồng hồ, server. */
export function createClient(
  store: SecureStore,
  clock: FakeClock,
  server: FakeServer,
  requestTimeoutMs?: number,
): LicenseClient {
  return new LicenseClient({
    apiUrl: API_URL,
    publicKeys: PUBLIC_KEYS,
    store,
    machineId: () => RAW_ID,
    appSalt: APP_SALT,
    appVersion: APP_VERSION,
    deviceName: DEVICE_NAME,
    os: OS,
    fetch: server.fetch,
    now: clock.now,
    monotonicNow: clock.monotonicNow,
    timers: clock.timers,
    requestTimeoutMs,
  });
}

/** Giá trị của ba khóa trong store (envelope đã parse). */
export async function storeState(store: SecureStore) {
  const envelope = await store.get('envelope');
  return {
    sessionToken: await store.get('sessionToken'),
    envelope: envelope === null ? null : (JSON.parse(envelope) as unknown),
    lastServerTime: await store.get('lastServerTime'),
  };
}
