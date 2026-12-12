import { createPrivateKey, generateKeyPairSync } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { rawPublicKeyBase64 } from '../modules/license/license-key';
import { GENERATE_KEYS_SYNOPSIS, generateKeys } from './generate-keys';

/**
 * Quyền của mỗi file ngay sau khi `writeFileSync` ghi xong, trước mọi `chmod` sau đó. `node:fs` giữ
 * nguyên hành vi (chỉ ghi lại quyền), để chứng minh file khóa không lúc nào rộng hơn 600.
 */
const mockModesAfterWrite: number[] = [];
jest.mock('node:fs', () => {
  const actual = jest.requireActual<typeof import('node:fs')>('node:fs');
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      actual.writeFileSync(...args);
      if (typeof args[0] === 'string') {
        mockModesAfterWrite.push(actual.statSync(args[0]).mode & 0o777);
      }
    },
  };
});

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

function run(args: string[], env: NodeJS.ProcessEnv = {}): Run {
  const log = jest.fn();
  const error = jest.fn();
  const code = generateKeys(args, { env, out: { log, error } });
  const join = (m: jest.Mock) => m.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
  return { code, stdout: join(log), stderr: join(error) };
}

/** `publicKey` in ra (dòng `publicKey: …`). */
function printedPublicKey(stdout: string): string | undefined {
  return /^publicKey: (\S+)$/m.exec(stdout)?.[1];
}

describe('generateKeys', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'license-generate-keys-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes a 0600 PKCS#8 Ed25519 key to LICENSE_PRIVATE_KEY_PATH (missing parent dir) and prints kid k1 and its public key (TCCN 1)', () => {
    const path = join(dir, 'keys', 'license_ed25519.pem');

    const { code, stdout, stderr } = run([], { LICENSE_PRIVATE_KEY_PATH: path });

    expect(code).toBe(0);
    expect(stderr).toBe('');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'keys')).mode & 0o777).toBe(0o700);
    const pem = readFileSync(path, 'utf8');
    expect(pem).toMatch(/^-----BEGIN PRIVATE KEY-----\n[\s\S]+\n-----END PRIVATE KEY-----\n$/);
    const key = createPrivateKey(pem);
    expect(key.asymmetricKeyType).toBe('ed25519');

    expect(stdout.split('\n')).toEqual([
      `Đã ghi khóa bí mật Ed25519 vào ${path} (quyền 600). Không commit file này; cất một bản sao ngoại tuyến.`,
      'kid: k1',
      `publicKey: ${rawPublicKeyBase64(key)}`,
    ]);
    const publicKey = printedPublicKey(stdout)!;
    expect(publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(publicKey, 'base64')).toHaveLength(32);
    // Không in khóa bí mật dưới bất kỳ dạng nào.
    expect(stdout).not.toContain('PRIVATE KEY');
    const der = key.export({ format: 'der', type: 'pkcs8' });
    const seed = der.subarray(der.length - 32);
    for (const encoding of ['base64', 'base64url', 'hex'] as const) {
      expect(stdout).not.toContain(seed.toString(encoding));
      expect(stdout).not.toContain(der.toString(encoding));
    }
  });

  it('creates the key file with mode 600 from the start, not only after chmod (umask 022)', () => {
    const path = join(dir, 'k.pem');
    mockModesAfterWrite.length = 0;
    const umask = process.umask(0o022);
    try {
      expect(run(['--out', path]).code).toBe(0);
    } finally {
      process.umask(umask);
    }
    expect(mockModesAfterWrite).toEqual([0o600]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('writes the backup key k2 to another path with --kid k2 --out (TCCN 5)', () => {
    const k1 = join(dir, 'k1.pem');
    const k2 = join(dir, 'k2.pem');
    expect(run([], { LICENSE_PRIVATE_KEY_PATH: k1 }).code).toBe(0);
    const k1Pem = readFileSync(k1);

    const { code, stdout } = run(['--kid', 'k2', '--out', k2], { LICENSE_PRIVATE_KEY_PATH: k1 });

    expect(code).toBe(0);
    expect(stdout).toMatch(/^kid: k2$/m);
    expect(statSync(k2).mode & 0o777).toBe(0o600);
    expect(printedPublicKey(stdout)).toBe(rawPublicKeyBase64(createPrivateKey(readFileSync(k2))));
    expect(readFileSync(k1).equals(k1Pem)).toBe(true);
    expect(readFileSync(k2).equals(k1Pem)).toBe(false);
  });

  it('runs without any environment (no DATABASE_URL) when --out is given', () => {
    const path = join(dir, 'k.pem');
    const { code, stdout } = run(['--out', path], {});
    expect(code).toBe(0);
    expect(stdout).toMatch(/^kid: k1$/m);
    expect(existsSync(path)).toBe(true);
  });

  it('defaults the kid to LICENSE_ACTIVE_KID, --kid wins', () => {
    const fromEnv = run(['--out', join(dir, 'a.pem')], { LICENSE_ACTIVE_KID: ' k2 ' });
    expect(fromEnv.stdout).toMatch(/^kid: k2$/m);
    const blankEnv = run(['--out', join(dir, 'b.pem')], { LICENSE_ACTIVE_KID: '  ' });
    expect(blankEnv.stdout).toMatch(/^kid: k1$/m);
    const flag = run(['--kid', 'k3', '--out', join(dir, 'c.pem')], { LICENSE_ACTIVE_KID: 'k2' });
    expect(flag.stdout).toMatch(/^kid: k3$/m);
  });

  it('resolves a relative --out against the working directory', () => {
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const { code, stdout } = run(['--out', './keys/dev.pem']);
      expect(code).toBe(0);
      // macOS: thư mục tạm là symlink (/var → /private/var), cwd là đường dẫn thật.
      const absolute = resolve(realpathSync(dir), 'keys/dev.pem');
      expect(stdout).toContain(`vào ${absolute} (quyền 600)`);
      expect(existsSync(absolute)).toBe(true);
    } finally {
      process.chdir(cwd);
    }
  });

  it('refuses to overwrite an existing file, which keeps its bytes', () => {
    const path = join(dir, 'license_ed25519.pem');
    expect(run(['--out', path]).code).toBe(0);
    const before = readFileSync(path);

    const { code, stdout, stderr } = run(['--out', path]);

    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain(path);
    expect(stderr).toContain('không ghi đè');
    expect(stderr).toContain('--out');
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it('refuses to overwrite a non-key file too', () => {
    const path = join(dir, 'notes.txt');
    writeFileSync(path, 'ghi chu');
    const { code } = run([], { LICENSE_PRIVATE_KEY_PATH: path });
    expect(code).toBe(1);
    expect(readFileSync(path, 'utf8')).toBe('ghi chu');
  });

  it.each([
    ['--out', (pem: string) => run(['--out', pem])],
    ['LICENSE_PRIVATE_KEY_PATH', (pem: string) => run([], { LICENSE_PRIVATE_KEY_PATH: pem })],
  ])(
    'refuses a pasted key as destination in %s, naming the source without echoing it',
    (source, generate) => {
      const pem = generateKeyPairSync('ed25519').privateKey.export({
        format: 'pem',
        type: 'pkcs8',
      }) as string;
      const cwd = process.cwd();
      process.chdir(dir);
      let result: Run;
      try {
        result = generate(pem);
      } finally {
        process.chdir(cwd);
      }

      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(
        `${source} phải là đường dẫn file khóa, không phải nội dung khóa.`,
      );
      for (const line of pem.split('\n').filter(Boolean)) {
        expect(result.stderr).not.toContain(line);
      }
      expect(readdirSync(dir)).toEqual([]); // không tạo thư mục hay file nào
    },
  );

  it('exits 1 naming LICENSE_PRIVATE_KEY_PATH when there is no destination', () => {
    for (const env of [{}, { LICENSE_PRIVATE_KEY_PATH: '' }, { LICENSE_PRIVATE_KEY_PATH: '  ' }]) {
      const { code, stdout, stderr } = run([], env);
      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain('LICENSE_PRIVATE_KEY_PATH');
      expect(stderr).toContain('--out');
    }
  });

  it.each([
    [['--force']],
    [['k2']],
    [['--kid']],
    [['--out']],
    [['--kid', '']],
    [['--kid', '--out', 'x.pem']],
    [['--out', 'a.pem', '--out', 'b.pem']],
    [['--kid', 'k1', '--kid', 'k2']],
    [['--kid=k2']],
    [['--kid', 'k 1']],
    [['--kid', 'k/../1']],
    [['--kid', 'k'.repeat(33)]],
  ])('rejects bad arguments %p with usage, writing nothing', (args) => {
    const { code, stdout, stderr } = run(
      args.map((a) => a.replace('x.pem', join(dir, 'x.pem'))),
      {
        LICENSE_PRIVATE_KEY_PATH: join(dir, 'default.pem'),
      },
    );

    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain(`Cách dùng: pnpm --filter api cli ${GENERATE_KEYS_SYNOPSIS}`);
    expect(existsSync(join(dir, 'default.pem'))).toBe(false);
    expect(existsSync(join(dir, 'x.pem'))).toBe(false);
  });

  it('rejects an invalid LICENSE_ACTIVE_KID when --kid is not given', () => {
    const { code, stderr } = run(['--out', join(dir, 'k.pem')], { LICENSE_ACTIVE_KID: 'k 1' });
    expect(code).toBe(1);
    expect(stderr).toContain('LICENSE_ACTIVE_KID');
    expect(existsSync(join(dir, 'k.pem'))).toBe(false);
  });

  it('reports a write failure with its error code instead of throwing', () => {
    const blocker = join(dir, 'a-file');
    writeFileSync(blocker, '');
    const path = join(blocker, 'k.pem'); // thư mục cha là một file

    const { code, stdout, stderr } = run(['--out', path]);

    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toBe(`Không ghi được khóa vào ${path} (mã lỗi EEXIST).`);
    expect(stderr).not.toContain('không ghi đè');
  });
});
