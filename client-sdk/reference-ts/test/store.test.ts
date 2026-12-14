import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileStore } from '../src/file-store.ts';
import { MemoryStore } from '../src/store.ts';
import { TOKEN, createClient, createHarness, k1 } from './support/harness.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'license-client-store-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function mode(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

async function fileData(path: string): Promise<Record<string, string>> {
  return JSON.parse(await readFile(path, 'utf8')) as Record<string, string>;
}

describe('FileStore với LicenseClient (TCCN 13)', () => {
  it('đăng nhập ghi file quyền 600; client mới cùng file gate được; đăng xuất xóa 3 khóa', async () => {
    const path = join(dir, 'license-store.json');
    const h = createHarness({ store: new FileStore(path) });
    h.server.reply(h.server.login(k1, { sessionToken: TOKEN }));
    await h.client.login('khach01', 'mat-khau-123');

    expect(await mode(path)).toBe(0o600);
    const saved = await fileData(path);
    expect(Object.keys(saved).sort()).toEqual(['envelope', 'lastServerTime', 'sessionToken']);
    expect(saved.sessionToken).toBe(TOKEN);
    expect(JSON.parse(saved.envelope ?? '')).toEqual(h.server.sentEnvelope(0));

    // Mở lại app: instance mới, store mới đọc cùng file.
    const reopened = createClient(new FileStore(path), h.clock, h.server);
    h.server.reply(h.server.license(k1), { kind: 'http', status: 204 });
    expect(await reopened.gate()).toMatchObject({ type: 'open', status: 'ACTIVE', offline: false });
    expect(h.server.requests[1]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(await mode(path)).toBe(0o600);

    await reopened.logout();
    const after = await fileData(path);
    expect(after).toEqual({});
    expect(await mode(path)).toBe(0o600);
    // Không để lại file tạm.
    expect(await readdir(dir)).toEqual(['license-store.json']);
  });

  it('mất mạng sau khi mở lại app: vào offline bằng envelope đã lưu trong file', async () => {
    const path = join(dir, 'store.json');
    const h = createHarness({ store: new FileStore(path) });
    h.server.reply(h.server.login(k1));
    await h.client.login('khach01', 'mat-khau-123');

    const reopened = createClient(new FileStore(path), h.clock, h.server);
    h.server.reply({ kind: 'networkError' });
    expect(await reopened.gate()).toMatchObject({ type: 'open', offline: true });
    reopened.stopHeartbeat();
  });
});

describe('FileStore', () => {
  it('file chưa có: get trả null, delete không tạo file', async () => {
    const path = join(dir, 'missing.json');
    const store = new FileStore(path);
    expect(await store.get('sessionToken')).toBeNull();
    await store.delete('sessionToken');
    expect(await readdir(dir)).toEqual([]);
  });

  it('ghi tuần tự trong một instance: không mất lần ghi nào khi gọi song song', async () => {
    const path = join(dir, 'store.json');
    const store = new FileStore(path);
    await Promise.all(Array.from({ length: 20 }, (_, i) => store.set(`k${i}`, `v${i}`)));
    const data = await fileData(path);
    expect(Object.keys(data)).toHaveLength(20);
    expect(await store.get('k7')).toBe('v7');
    expect(await readdir(dir)).toEqual(['store.json']);
  });

  it('file có sẵn với quyền rộng hơn được siết về 600 khi ghi', async () => {
    const path = join(dir, 'store.json');
    await writeFile(path, '{"other":"x"}');
    await chmod(path, 0o644);
    const store = new FileStore(path);
    await store.set('sessionToken', 'tok');
    expect(await mode(path)).toBe(0o600);
    expect(await fileData(path)).toEqual({ other: 'x', sessionToken: 'tok' });
  });

  it('nội dung hỏng đọc như rỗng; lần ghi sau thay thế', async () => {
    const path = join(dir, 'store.json');
    await writeFile(path, '{broken');
    const store = new FileStore(path);
    expect(await store.get('sessionToken')).toBeNull();
    await store.set('sessionToken', 'tok');
    expect(await fileData(path)).toEqual({ sessionToken: 'tok' });
  });

  it('khóa kế thừa của Object không bị đọc nhầm', async () => {
    const store = new FileStore(join(dir, 'store.json'));
    expect(await store.get('toString')).toBeNull();
    expect(await store.get('__proto__')).toBeNull();
  });
});

describe('MemoryStore', () => {
  it('get, set, delete cùng interface SecureStore', async () => {
    const store = new MemoryStore({ sessionToken: 'tok', envelope: null });
    expect(await store.get('sessionToken')).toBe('tok');
    expect(await store.get('envelope')).toBeNull();
    await store.set('lastServerTime', '2026-12-13T03:00:00.000Z');
    await store.delete('sessionToken');
    expect(store.snapshot()).toEqual({ lastServerTime: '2026-12-13T03:00:00.000Z' });
  });
});
