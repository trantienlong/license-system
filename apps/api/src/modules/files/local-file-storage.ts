import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { FileStorage } from './file-storage';

function isNotFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

/**
 * `FileStorage` trên đĩa, dưới thư mục `root` (`UPLOAD_DIR`). Thư mục con được tạo khi ghi.
 * Khóa sau khi `resolve` phải nằm trong `root` (không nhận `..`, đường dẫn tuyệt đối, khóa rỗng):
 * sai thì ném lỗi, không chạm tới đĩa.
 */
export class LocalFileStorage implements FileStorage {
  private readonly root: string;
  /** `root` kèm dấu phân cách ở cuối: mọi file phải nằm dưới tiền tố này. */
  private readonly prefix: string;

  constructor(root: string) {
    this.root = resolve(root);
    this.prefix = this.root.endsWith(sep) ? this.root : this.root + sep;
  }

  /** Đường dẫn tuyệt đối của `key`. Ném lỗi khi khóa trỏ ra ngoài `root`. */
  pathOf(key: string): string {
    const path = resolve(this.root, key);
    if (key.includes('\0') || !path.startsWith(this.prefix)) {
      throw new Error(`Khóa file không hợp lệ: ${JSON.stringify(key)}`);
    }
    return path;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string): Promise<Buffer | null> {
    const path = this.pathOf(key);
    try {
      return await readFile(path);
    } catch (err) {
      if (isNotFound(err)) {
        return null;
      }
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const path = this.pathOf(key);
    try {
      await unlink(path);
    } catch (err) {
      if (!isNotFound(err)) {
        throw err;
      }
    }
  }
}
