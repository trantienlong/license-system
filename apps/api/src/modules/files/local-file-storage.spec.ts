import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFileStorage } from './local-file-storage';

describe('LocalFileStorage', () => {
  let base: string;
  let root: string;
  let storage: LocalFileStorage;

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'local-file-storage-'));
    // Thư mục gốc chưa tồn tại: put phải tự tạo.
    root = join(base, 'uploads');
    storage = new LocalFileStorage(root);
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('writes under the root, creating the folders, and reads the same bytes back', async () => {
    const data = Buffer.from([0, 1, 2, 250, 255]);

    await storage.put('logos/a.png', data);

    expect(await readFile(join(root, 'logos', 'a.png'))).toEqual(data);
    expect(await storage.get('logos/a.png')).toEqual(data);
  });

  it('overwrites an existing file', async () => {
    await storage.put('logos/a.png', Buffer.from('cũ'));
    await storage.put('logos/a.png', Buffer.from('mới'));

    expect((await storage.get('logos/a.png'))?.toString()).toBe('mới');
  });

  it('returns null for a missing file', async () => {
    await expect(storage.get('logos/none.png')).resolves.toBeNull();
  });

  it('deletes a file, and ignores a file that is already gone', async () => {
    await storage.put('logos/a.png', Buffer.from('x'));

    await storage.delete('logos/a.png');
    await expect(stat(join(root, 'logos', 'a.png'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(storage.delete('logos/a.png')).resolves.toBeUndefined();
    await expect(storage.delete('other/none.png')).resolves.toBeUndefined();
  });

  it.each(['../outside.png', 'logos/../../outside.png', '/etc/passwd', '', '.', 'logos/\0.png'])(
    'rejects the key %p without touching the disk',
    async (key) => {
      await expect(storage.put(key, Buffer.from('x'))).rejects.toThrow('Khóa file không hợp lệ');
      await expect(storage.get(key)).rejects.toThrow('Khóa file không hợp lệ');
      await expect(storage.delete(key)).rejects.toThrow('Khóa file không hợp lệ');
      expect(await readdir(base)).toEqual([]);
    },
  );

  it('allows a key that normalizes to a path inside the root', async () => {
    await storage.put('logos/../logos/b.png', Buffer.from('b'));

    expect(storage.pathOf('logos/../logos/b.png')).toBe(join(root, 'logos', 'b.png'));
    expect((await storage.get('logos/b.png'))?.toString()).toBe('b');
  });

  it('propagates errors other than a missing file', async () => {
    // Đường dẫn là thư mục: đọc lỗi EISDIR, không phải "không có file".
    await storage.put('logos/a.png', Buffer.from('x'));
    await expect(storage.get('logos')).rejects.toMatchObject({ code: 'EISDIR' });

    // Thư mục cha là file thường: ghi lỗi.
    await writeFile(join(root, 'file'), 'x');
    await expect(storage.put('file/child.png', Buffer.from('x'))).rejects.toBeDefined();
  });
});
