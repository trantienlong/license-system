import { randomUUID } from 'node:crypto';
import { chmod, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { SecureStore } from './store.ts';

const FILE_MODE = 0o600;

function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/**
 * `SecureStore` bằng một file JSON quyền 600 (architecture 8.4, dòng Linux; dùng cho test và
 * script smoke, app thật dùng Keychain / DPAPI…). Chỉ chạy trên Node (`node:fs`), nên tách khỏi
 * lõi và export ở `@license-system/client-reference/file-store`.
 *
 * - Mỗi lần ghi: đọc object hiện có, sửa một khóa, ghi ra file tạm cùng thư mục (quyền 600, tạo
 *   mới độc quyền) rồi `rename` đè file chính, rồi `chmod 600` (file đã có từ trước với quyền rộng
 *   hơn cũng được siết lại).
 * - File chưa có (`ENOENT`) đọc như object rỗng; nội dung không phải JSON object cũng coi như rỗng
 *   (tương đương đã đăng xuất), lần ghi sau sẽ thay thế.
 * - Mọi thao tác của một instance chạy tuần tự, nên đọc luôn thấy lần ghi trước đó.
 */
export class FileStore implements SecureStore {
  readonly #path: string;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(path: string) {
    this.#path = path;
  }

  get(key: string): Promise<string | null> {
    return this.#serial(async () => {
      const data = await this.#read();
      return Object.hasOwn(data, key) ? (data[key] ?? null) : null;
    });
  }

  set(key: string, value: string): Promise<void> {
    return this.#serial(async () => {
      const data = await this.#read();
      data[key] = value;
      await this.#write(data);
    });
  }

  delete(key: string): Promise<void> {
    return this.#serial(async () => {
      const data = await this.#read();
      if (!Object.hasOwn(data, key)) {
        return;
      }
      delete data[key];
      await this.#write(data);
    });
  }

  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #read(): Promise<Record<string, string>> {
    let text: string;
    try {
      text = await readFile(this.#path, 'utf8');
    } catch (error) {
      if (isEnoent(error)) {
        return {};
      }
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return {};
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const data: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        data[key] = value;
      }
    }
    return data;
  }

  async #write(data: Record<string, string>): Promise<void> {
    const temp = join(dirname(this.#path), `.${basename(this.#path)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, `${JSON.stringify(data)}\n`, { mode: FILE_MODE, flag: 'wx' });
      await rename(temp, this.#path);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
    await chmod(this.#path, FILE_MODE);
  }
}
