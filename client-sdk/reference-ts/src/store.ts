/**
 * Nơi lưu an toàn của app (architecture 8.4: Keychain, DPAPI, file quyền 600…). Thư viện chỉ dùng
 * ba khóa chuỗi `STORE_KEY`; mốc đồng hồ đơn điệu không bao giờ được lưu (chỉ tin trong cùng một
 * lần chạy).
 */
export interface SecureStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Ba khóa của store: token phiên, envelope đã xác minh (JSON), `lastServerTime` (ISO). */
export const STORE_KEY = {
  SESSION_TOKEN: 'sessionToken',
  ENVELOPE: 'envelope',
  LAST_SERVER_TIME: 'lastServerTime',
} as const;

/** Store trong bộ nhớ (test, hoặc app không cần nhớ đăng nhập). */
export class MemoryStore implements SecureStore {
  readonly #data = new Map<string, string>();

  constructor(initial: Readonly<Record<string, string | null>> = {}) {
    for (const [key, value] of Object.entries(initial)) {
      if (value !== null) {
        this.#data.set(key, value);
      }
    }
  }

  async get(key: string): Promise<string | null> {
    return this.#data.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.#data.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.#data.delete(key);
  }

  /** Ảnh chụp toàn bộ khóa (test). */
  snapshot(): Record<string, string> {
    return Object.fromEntries(this.#data);
  }
}
