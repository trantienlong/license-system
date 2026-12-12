import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EnvValidationError } from '../../config/env';
import { loadLicenseSigningKey, rawPublicKeyBase64 } from './license-key';

const HEADER = 'Cấu hình môi trường không hợp lệ:';

function ed25519Pem(): string {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ format: 'pem', type: 'pkcs8' }) as string;
}

/** Gọi loadLicenseSigningKey và trả lỗi nó ném (test thất bại nếu không ném). */
function loadError(path: string): EnvValidationError {
  try {
    loadLicenseSigningKey(path, 'k1');
  } catch (err) {
    expect(err).toBeInstanceOf(EnvValidationError);
    return err as EnvValidationError;
  }
  throw new Error('loadLicenseSigningKey không ném lỗi');
}

describe('loadLicenseSigningKey', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'license-key-spec-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Ghi `content` vào file mới trong thư mục tạm và trả đường dẫn. */
  function file(name: string, content: string | Buffer): string {
    const path = join(dir, name);
    writeFileSync(path, content, { mode: 0o600 });
    return path;
  }

  it('loads a PKCS#8 Ed25519 key with its kid and 32-byte raw public key', () => {
    const pem = ed25519Pem();
    const key = loadLicenseSigningKey(file('k1.pem', pem), 'k2');

    expect(key.kid).toBe('k2');
    expect(key.privateKey.type).toBe('private');
    expect(key.privateKey.asymmetricKeyType).toBe('ed25519');
    expect(key.publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(key.publicKey, 'base64')).toHaveLength(32);
    expect(key.publicKey).toBe(rawPublicKeyBase64(createPrivateKey(pem)));
  });

  it('names the variable, the path and the generate-keys command when the file is missing', () => {
    const path = join(dir, 'missing', 'license_ed25519.pem');
    const err = loadError(path);

    expect(err.issues).toEqual([
      {
        variable: 'LICENSE_PRIVATE_KEY_PATH',
        message: `không có file khóa ở ${path}. Sinh khóa: pnpm --filter api cli generate-keys`,
      },
    ]);
    expect(err.message.split('\n')).toEqual([
      HEADER,
      `- LICENSE_PRIVATE_KEY_PATH: không có file khóa ở ${path}. Sinh khóa: pnpm --filter api cli generate-keys`,
    ]);
  });

  it('reports a directory as unreadable', () => {
    const path = join(dir, 'a-directory.pem');
    mkdirSync(path);
    const err = loadError(path);

    expect(err.issues).toEqual([
      { variable: 'LICENSE_PRIVATE_KEY_PATH', message: `không đọc được file khóa ở ${path}` },
    ]);
  });

  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ed25519 = generateKeyPairSync('ed25519');
  const x25519 = generateKeyPairSync('x25519');
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const encrypted = ed25519.privateKey.export({
    format: 'pem',
    type: 'pkcs8',
    cipher: 'aes-256-cbc',
    passphrase: 'mat-khau-khoa',
  }) as string;

  it.each<[string, string | Buffer]>([
    ['garbage text', 'day khong phai khoa PEM\n'],
    ['an empty file', ''],
    ['random bytes', Buffer.from([0x30, 0x82, 0x01, 0x02, 0xff, 0x00, 0x13, 0x37])],
    ['an RSA private key', rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string],
    ['an Ed25519 public key', ed25519.publicKey.export({ format: 'pem', type: 'spki' }) as string],
    ['an X25519 private key', x25519.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string],
    ['an EC P-256 private key', ec.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string],
    ['a passphrase-protected Ed25519 key', encrypted],
  ])('rejects %s without echoing the file content', (name, content) => {
    const path = file(`${name.replace(/\W+/g, '-')}.pem`, content);
    const err = loadError(path);

    expect(err.issues).toEqual([
      {
        variable: 'LICENSE_PRIVATE_KEY_PATH',
        message: `file ${path} không phải khóa bí mật Ed25519 dạng PEM`,
      },
    ]);
    expect(err.message.split('\n')).toHaveLength(2);
    expect(err.message).not.toContain('BEGIN');
    expect(err.message).not.toContain('PRIVATE KEY');
    const text = Buffer.isBuffer(content) ? content.toString('latin1') : content;
    for (const line of text.split('\n').filter((l) => l.length >= 8 && !l.startsWith('-----'))) {
      expect(err.message).not.toContain(line);
    }
    expect(err.stack ?? '').not.toContain('BEGIN');
  });
});

describe('rawPublicKeyBase64', () => {
  it('returns the same 44-character string for the private key and its public key', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const raw = rawPublicKeyBase64(privateKey);

    expect(raw).toHaveLength(44);
    expect(raw.endsWith('=')).toBe(true);
    expect(rawPublicKeyBase64(publicKey)).toBe(raw);
    // 32 byte cuối của SPKI DER Ed25519 là khóa công khai thô.
    const spki = publicKey.export({ format: 'der', type: 'spki' });
    expect(Buffer.from(raw, 'base64').equals(spki.subarray(spki.length - 32))).toBe(true);
  });

  it('refuses a key that is not Ed25519', () => {
    const { privateKey } = generateKeyPairSync('x25519');
    expect(() => rawPublicKeyBase64(privateKey)).toThrow(TypeError);
  });
});
