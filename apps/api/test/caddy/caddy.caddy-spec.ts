import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ErrorCode } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { MAX_FAILED_LOGINS } from '../../src/modules/admin-auth/login-attempts.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TEST_PASSWORD, createAdminUser } from '../support/admin-users';
import { CaptureStream, type LogLine } from '../support/capture-stream';
import {
  DEFAULT_APP_VERSION,
  DEFAULT_CLIENT_PASSWORD,
  createLoginCustomer,
  randomFingerprint,
  randomNonce,
} from '../support/client-sessions';
import { createTestApp } from '../support/create-test-app';

/**
 * Kiểm tra Caddy thật đứng trước api (Story 7.2 TCCN 9, 10). Chạy riêng bằng `pnpm check:caddy`
 * (build web admin rồi `pnpm --filter api test:caddy`), cần Docker và DB `postgres-test`
 * (`TEST_DATABASE_URL`); không nằm trong `pnpm test` hay `test:e2e`.
 *
 * Dựng: api thật (`createTestApp`, log thu vào `CaptureStream`) lắng nghe ở máy chạy test; một mạng
 * Docker riêng (tên ngẫu nhiên, subnet cố định) gồm container Caddy (`docker/Caddyfile`, bản build
 * `apps/admin/dist`, `DOMAIN=:80`, upstream `host.docker.internal:<cổng api>`) và hai container
 * `curlimages/curl` ở hai IP cố định (client 1, client 2). Mọi request đi từ container client qua Caddy.
 *
 * Lệnh `docker` chạy bất đồng bộ (`execFile`, không qua shell): api chạy trong chính tiến trình Jest
 * này, lệnh đồng bộ (`execFileSync`) chặn event loop nên api không trả lời được request đi qua Caddy.
 */

const REPO_ROOT = resolve(__dirname, '../../../..');
const CADDYFILE = join(REPO_ROOT, 'docker/Caddyfile');
const ADMIN_DIST = join(REPO_ROOT, 'apps/admin/dist');
const INDEX_HTML = join(ADMIN_DIST, 'index.html');

/** Tag ghim (Dev Notes Story 7.2, architecture mục 3). */
const CADDY_IMAGE = 'caddy:2.11.9-alpine';
const CURL_IMAGE = 'curlimages/curl:8.24.0';

/** Subnet ít gặp để không trùng mạng Docker có sẵn; mỗi container một IP cố định. */
const SUBNET_PREFIX = '10.241.173';
const CADDY_IP = `${SUBNET_PREFIX}.10`;
/**
 * Client gọi Caddy theo tên (alias trong mạng Docker), không theo IP: header `Host` và
 * `X-Forwarded-Host` (pino-http ghi header request) không chứa IP của Caddy, để phép kiểm "log không
 * có IP của Caddy" chỉ bắt đúng IP của proxy.
 */
const CADDY_HOST = 'license-caddy';
const CLIENT_1_IP = `${SUBNET_PREFIX}.21`;
const CLIENT_2_IP = `${SUBNET_PREFIX}.22`;

/**
 * Docker Desktop (macOS, Windows) chuyển `host.docker.internal` về loopback của máy, nên api chỉ cần
 * lắng nghe 127.0.0.1. Docker trên Linux đi qua IP gateway của bridge, cần lắng nghe mọi địa chỉ.
 */
const LISTEN_HOST = process.platform === 'linux' ? '0.0.0.0' : '127.0.0.1';

/** Giới hạn mặc định của throttler (`app.module.ts`): 300 request / phút / IP. */
const THROTTLE_LIMIT = 300;
const THROTTLE_WINDOW_MS = 60_000;
/** IP giả client tự đặt vào `X-Forwarded-For`. */
const SPOOFED_IP = '203.0.113.77';
const WRONG_PASSWORD = 'mat-khau-sai-123';
/** Chỉ thị CSP tối thiểu của trang admin (TCCN 10). */
const REQUIRED_CSP = [
  "default-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
];

const execFileAsync = promisify(execFile);

interface DockerResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Chạy `docker <args>`, trả mã thoát và đầu ra (không ném lỗi khi mã khác 0). Ném lỗi khi không chạy
 * được `docker` hoặc quá `timeoutMs`.
 */
async function runDocker(args: string[], timeoutMs = 60_000): Promise<DockerResult> {
  try {
    const { stdout, stderr } = await execFileAsync('docker', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: timeoutMs,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const failed = err as { code?: unknown; stdout?: string; stderr?: string };
    if (typeof failed.code !== 'number') {
      throw err;
    }
    return { code: failed.code, stdout: failed.stdout ?? '', stderr: failed.stderr ?? '' };
  }
}

/** Như `runDocker` nhưng mã thoát khác 0 thì ném lỗi kèm stderr; trả stdout. */
async function docker(args: string[], timeoutMs?: number): Promise<string> {
  const result = await runDocker(args, timeoutMs);
  if (result.code !== 0) {
    throw new Error(
      `\`docker ${args.join(' ')}\` lỗi (mã ${result.code}): ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

/** Image chưa có ở máy thì kéo về (lần đầu có thể lâu). */
async function ensureImage(image: string): Promise<void> {
  if ((await runDocker(['image', 'inspect', image])).code !== 0) {
    await docker(['pull', image], 240_000);
  }
}

interface HttpResponse {
  status: number;
  /** Tên header viết thường; header lặp lại được nối bằng `, `. */
  headers: Record<string, string>;
  body: string;
}

/** Tách đầu ra của `curl -D - -o -`: dòng trạng thái và header, một dòng trống, rồi body. */
function parseCurlOutput(output: string): HttpResponse {
  const end = output.indexOf('\r\n\r\n');
  if (end < 0) {
    throw new Error(`Phản hồi không có khối header: ${output.slice(0, 200)}`);
  }
  const [statusLine = '', ...lines] = output.slice(0, end).split('\r\n');
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      headers[name] = name in headers ? `${headers[name]}, ${value}` : value;
    }
  }
  return { status: Number(statusLine.split(' ')[1]), headers, body: output.slice(end + 4) };
}

interface CurlRequestOptions {
  method?: 'GET' | 'POST';
  /** Body JSON (kèm `Content-Type: application/json`). */
  json?: unknown;
  headers?: Record<string, string>;
  /** Bỏ body (file tĩnh lớn), chỉ lấy trạng thái và header. */
  discardBody?: boolean;
}

/** Vòng lặp `sh` trong container curl: `$1` lượt GET tới `$2`, in mã trạng thái mỗi lượt một dòng. */
const REPEAT_SCRIPT =
  'i=0; while [ "$i" -lt "$1" ]; do ' +
  'curl -sS --max-time 20 -o /dev/null -w "%{http_code}\\n" "$2" || exit 1; ' +
  'i=$((i + 1)); done';

/**
 * Một container `curlimages/curl` ở IP cố định, gọi Caddy bằng `docker exec … curl`. Đếm request
 * `/api/*` đã gửi (throttler đếm mọi route của một IP chung một ngân sách) và giữ `X-Request-Id` của
 * phản hồi api để đối chiếu với log.
 */
class CurlClient {
  apiRequests = 0;
  /** Lúc gửi request `/api/*` đầu tiên: cửa sổ một phút của throttler mở từ đây. */
  firstApiRequestAt: number | undefined;
  readonly requestIds: string[] = [];

  constructor(
    readonly container: string,
    readonly ip: string,
  ) {}

  async request(path: string, options: CurlRequestOptions = {}): Promise<HttpResponse> {
    const args = ['exec', this.container, 'curl', '-sS', '--max-time', '20', '-D', '-'];
    args.push('-o', options.discardBody ? '/dev/null' : '-', '-X', options.method ?? 'GET');
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      args.push('-H', `${name}: ${value}`);
    }
    if (options.json !== undefined) {
      args.push('-H', 'Content-Type: application/json', '--data-raw', JSON.stringify(options.json));
    }
    args.push(`http://${CADDY_HOST}${path}`);
    this.countApi(path, 1);
    const res = parseCurlOutput(await docker(args));
    const requestId = res.headers['x-request-id'];
    if (requestId) {
      this.requestIds.push(requestId);
    }
    return res;
  }

  /** `count` lượt GET liên tiếp trong một lệnh `docker exec` (nhanh): mã trạng thái từng lượt. */
  async repeat(path: string, count: number): Promise<number[]> {
    this.countApi(path, count);
    const out = await docker(
      [
        'exec',
        this.container,
        'sh',
        '-c',
        REPEAT_SCRIPT,
        'sh',
        String(count),
        `http://${CADDY_HOST}${path}`,
      ],
      120_000,
    );
    return out
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map(Number);
  }

  private countApi(path: string, count: number): void {
    if (path.startsWith('/api/')) {
      this.firstApiRequestAt ??= Date.now();
      this.apiRequests += count;
    }
  }
}

/** `error.code` của body lỗi; body không phải JSON (ví dụ 502 của Caddy) thì trả nguyên body để dễ đọc. */
function errorCodeOf(res: HttpResponse): unknown {
  try {
    return (JSON.parse(res.body) as { error?: { code?: unknown } }).error?.code;
  } catch {
    return res.body.slice(0, 200);
  }
}

function expectError(res: HttpResponse, status: number, code: string): void {
  expect({ status: res.status, code: errorCodeOf(res) }).toEqual({ status, code });
}

function cspDirectives(header: string | undefined): string[] {
  return (header ?? '')
    .split(';')
    .map((directive) => directive.trim().replace(/\s+/g, ' '))
    .filter((directive) => directive !== '');
}

/** Header của nhánh trang admin (TCCN 10) và không lộ phần mềm máy chủ. */
function expectAdminPageHeaders(res: HttpResponse): void {
  const csp = cspDirectives(res.headers['content-security-policy']);
  for (const directive of REQUIRED_CSP) {
    expect(csp).toContain(directive);
  }
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['referrer-policy']).toBe('no-referrer');
  expect(res.headers).not.toHaveProperty('server');
  expect(res.headers).not.toHaveProperty('via');
}

/** Dòng log request của pino-http (ghi khi phản hồi xong), khác log ứng dụng trong request. */
function isRequestLine(line: LogLine): boolean {
  return typeof line.req === 'object' && typeof line.res === 'object' && 'responseTime' in line;
}

function requestOf(line: LogLine): Record<string, unknown> {
  return line.req as Record<string, unknown>;
}

/** pino-http ghi dòng log khi phản hồi 'finish', có thể sau khi curl đã nhận xong: chờ đủ số dòng. */
async function waitForRequestLines(stream: CaptureStream, count: number): Promise<LogLine[]> {
  for (let i = 0; i < 50; i++) {
    const lines = stream.lines().filter(isRequestLine);
    if (lines.length >= count) {
      return lines;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return stream.lines().filter(isRequestLine);
}

describe('Caddy in front of the API (Docker, TCCN 9, 10)', () => {
  const stream = new CaptureStream();
  const network = `caddy-check-${randomBytes(4).toString('hex')}`;
  const caddyContainer = `${network}-caddy`;
  const client1 = new CurlClient(`${network}-client1`, CLIENT_1_IP);
  const client2 = new CurlClient(`${network}-client2`, CLIENT_2_IP);
  /** Container đã (định) tạo và mạng: `afterAll` xóa kể cả khi `beforeAll` hay test trượt. */
  const containers: string[] = [];
  let networkCreated = false;
  let app: NestExpressApplication | undefined;
  let prisma: PrismaService;
  let indexHtml: string;

  beforeAll(async () => {
    if (!existsSync(INDEX_HTML)) {
      throw new Error(
        'Chưa có bản build web admin (apps/admin/dist/index.html). Chạy `pnpm --filter admin build` ' +
          'trước, hoặc chạy `pnpm check:caddy` (build rồi kiểm tra).',
      );
    }
    indexHtml = readFileSync(INDEX_HTML, 'utf8');
    if ((await runDocker(['version', '--format', '{{.Server.Version}}'])).code !== 0) {
      throw new Error('Không gọi được Docker. Kiểm tra Caddy cần Docker đang chạy.');
    }
    await ensureImage(CADDY_IMAGE);
    await ensureImage(CURL_IMAGE);

    // global-setup đặt LOG_LEVEL=silent cho e2e; file này đọc log request ở mức info.
    const previousLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'info';
    try {
      app = await createTestApp({ logDestination: stream });
    } finally {
      if (previousLogLevel === undefined) {
        delete process.env.LOG_LEVEL;
      } else {
        process.env.LOG_LEVEL = previousLogLevel;
      }
    }
    await app.listen(0, LISTEN_HOST);
    const { port } = app.getHttpServer().address() as AddressInfo;
    prisma = app.get(PrismaService);

    try {
      await docker(['network', 'create', '--subnet', `${SUBNET_PREFIX}.0/24`, network]);
    } catch (err) {
      throw new Error(
        `Không tạo được mạng Docker ${SUBNET_PREFIX}.0/24. Nếu còn mạng \`caddy-check-*\` của lần ` +
          'chạy bị ngắt thì xóa nó (`docker network rm`); nếu trùng mạng khác thì đổi SUBNET_PREFIX. ' +
          `${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }
    networkCreated = true;
    containers.push(caddyContainer);
    await docker([
      'run',
      '-d',
      '--name',
      caddyContainer,
      '--network',
      network,
      '--ip',
      CADDY_IP,
      '--network-alias',
      CADDY_HOST,
      '--add-host',
      'host.docker.internal:host-gateway',
      '-e',
      'DOMAIN=:80',
      '-e',
      `API_UPSTREAM=host.docker.internal:${port}`,
      '-v',
      `${CADDYFILE}:/etc/caddy/Caddyfile:ro`,
      '-v',
      `${ADMIN_DIST}:/srv/admin:ro`,
      CADDY_IMAGE,
    ]);
    for (const client of [client1, client2]) {
      containers.push(client.container);
      await docker([
        'run',
        '-d',
        '--name',
        client.container,
        '--network',
        network,
        '--ip',
        client.ip,
        CURL_IMAGE,
        'sleep',
        'infinity',
      ]);
    }

    // Chờ Caddy phục vụ trang admin (file tĩnh, không tới api nên không tính vào throttler).
    const deadline = Date.now() + 30_000;
    for (;;) {
      const probe = await runDocker([
        'exec',
        client2.container,
        'curl',
        '-s',
        '-o',
        '/dev/null',
        '-w',
        '%{http_code}',
        '--max-time',
        '2',
        `http://${CADDY_HOST}/`,
      ]);
      if (probe.stdout === '200') {
        break;
      }
      if (Date.now() > deadline) {
        const logs = await runDocker(['logs', caddyContainer]);
        throw new Error(`Caddy chưa sẵn sàng sau 30 giây:\n${logs.stdout}${logs.stderr}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    // Caddy tới được api (client 2, không đụng ngân sách throttler của client 1).
    const health = await client2.request('/api/health');
    if (health.status !== 200) {
      throw new Error(
        `Caddy không tới được api ở host.docker.internal:${port} (${LISTEN_HOST}): ` +
          `${health.status} ${health.body.slice(0, 200)}`,
      );
    }
  });

  afterAll(async () => {
    // Xóa container trước (đóng kết nối keep-alive của Caddy tới api), rồi mạng, rồi đóng app.
    for (const name of [...containers].reverse()) {
      await runDocker(['rm', '-f', name]).catch(() => undefined);
    }
    if (networkCreated) {
      await runDocker(['network', 'rm', network]).catch(() => undefined);
    }
    await app?.close();
  });

  describe('admin build', () => {
    it('has no inline script and no inline event handler in index.html (CSP script-src self)', () => {
      const scripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
      expect(scripts.length).toBeGreaterThan(0);
      // Mọi thẻ `<script` đều đã khớp ở trên (có thẻ đóng).
      expect(indexHtml.match(/<script\b/gi)).toHaveLength(scripts.length);
      for (const [, attributes = '', content = ''] of scripts) {
        expect(attributes).toMatch(/\ssrc\s*=/i);
        expect(content.trim()).toBe('');
      }
      expect(indexHtml).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
      expect(indexHtml).not.toMatch(/javascript:/i);
    });
  });

  describe('admin pages and proxy (TCCN 10)', () => {
    it('serves /, a deep SPA route and a static asset with the CSP and security headers, without Server', async () => {
      const asset = /\s(?:src|href)="(\/assets\/[^"]+)"/.exec(indexHtml)?.[1];
      if (!asset) {
        throw new Error('index.html không tham chiếu file nào trong /assets/');
      }

      const home = await client2.request('/');
      const deep = await client2.request('/customers');
      const file = await client2.request(asset, { discardBody: true });
      for (const res of [home, deep, file]) {
        expect(res.status).toBe(200);
        expectAdminPageHeaders(res);
      }
      // Route sâu của React Router: Caddy trả index.html.
      expect(home.body).toBe(indexHtml);
      expect(deep.body).toBe(indexHtml);
      expect(deep.headers['content-type']).toMatch(/^text\/html/);
      // Đúng file tĩnh, không phải index.html dự phòng.
      expect(file.headers['content-type']).not.toMatch(/^text\/html/);
      expect(Number(file.headers['content-length'])).toBe(statSync(join(ADMIN_DIST, asset)).size);
    });

    it('proxies /api/* to the API, which keeps its own helmet headers', async () => {
      const page = await client2.request('/');
      const res = await client2.request('/api/health');

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ status: 'ok' });
      // Header do api đặt (pino-http, helmet), không phải CSP của trang admin.
      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['content-security-policy']).not.toBe(
        page.headers['content-security-policy'],
      );
      expect(res.headers).not.toHaveProperty('server');
      expect(res.headers).not.toHaveProperty('via');
    });

    it('proxies /ws to the Socket.IO server of the API, by polling and by WebSocket', async () => {
      const page = await client2.request('/');
      // Bắt tay engine.io trả gói open (`0{"sid":…}`) không cần đăng nhập: access token chỉ kiểm ở
      // middleware của namespace (gói connect sau đó).
      const polling = await client2.request('/ws/?EIO=4&transport=polling');
      expect(polling.status).toBe(200);
      expect(polling.body.startsWith('0{')).toBe(true);
      expect(polling.body).toContain('"sid"');
      expect(polling.headers['content-security-policy']).not.toBe(
        page.headers['content-security-policy'],
      );
      expect(polling.headers).not.toHaveProperty('server');

      // Nâng cấp WebSocket qua Caddy: 101 rồi gói open. Socket.IO giữ kết nối mở nên curl dừng vì hết
      // giờ (mã 28), đầu ra vẫn đủ.
      const ws = await runDocker([
        'exec',
        client2.container,
        'curl',
        '-sS',
        '-N',
        '--max-time',
        '3',
        '-D',
        '-',
        `ws://${CADDY_HOST}/ws/?EIO=4&transport=websocket`,
      ]);
      expect([0, 28]).toContain(ws.code);
      const upgraded = parseCurlOutput(ws.stdout);
      expect(upgraded.status).toBe(101);
      expect(upgraded.body.startsWith('0{')).toBe(true);
      expect(upgraded.body).toContain('"sid"');
    });
  });

  /**
   * TCCN 9. Thứ tự quan trọng: mọi request `/api/*` của client 1 (đăng nhập ở hai cổng rồi throttler)
   * nằm trong cùng một phút, vì throttler đếm 300 lượt / phút theo IP, mở cửa sổ từ lượt đầu tiên.
   * Các test trên chỉ dùng client 2.
   */
  describe('client IP behind Caddy (TCCN 9)', () => {
    const staffUsername = 'caddy.staff';
    let customerUsername: string;

    beforeAll(async () => {
      const staff = await createAdminUser(prisma, { username: staffUsername });
      const customer = await createLoginCustomer(prisma, { ownerId: staff.id });
      customerUsername = customer.username;
    });

    const adminLogin = (client: CurlClient, password: string, headers?: Record<string, string>) =>
      client.request('/api/admin/auth/login', {
        method: 'POST',
        json: { username: staffUsername, password },
        headers,
      });

    const appLogin = (client: CurlClient, password: string, headers?: Record<string, string>) =>
      client.request('/api/client/auth/login', {
        method: 'POST',
        json: {
          username: customerUsername,
          password,
          fingerprint: randomFingerprint(),
          deviceName: 'Máy thử',
          os: 'macOS 15.1',
          appVersion: DEFAULT_APP_VERSION,
          nonce: randomNonce(),
        },
        headers,
      });

    it('locks the web admin login of client 1 only, even with a spoofed X-Forwarded-For', async () => {
      for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
        expectError(await adminLogin(client1, WRONG_PASSWORD), 401, ErrorCode.INVALID_CREDENTIALS);
      }
      expectError(await adminLogin(client1, WRONG_PASSWORD), 423, ErrorCode.ACCOUNT_TEMP_LOCKED);
      // Caddy bỏ X-Forwarded-For client tự gửi: api vẫn thấy IP của client 1.
      expectError(
        await adminLogin(client1, WRONG_PASSWORD, { 'X-Forwarded-For': SPOOFED_IP }),
        423,
        ErrorCode.ACCOUNT_TEMP_LOCKED,
      );
      expectError(await adminLogin(client1, TEST_PASSWORD), 423, ErrorCode.ACCOUNT_TEMP_LOCKED);

      const other = await adminLogin(client2, TEST_PASSWORD);
      expect(other.status).toBe(200);
      expect(typeof (JSON.parse(other.body) as { accessToken?: unknown }).accessToken).toBe(
        'string',
      );
    });

    it('locks the client API login of client 1 only, even with a spoofed X-Forwarded-For', async () => {
      for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
        expectError(await appLogin(client1, WRONG_PASSWORD), 401, ErrorCode.INVALID_CREDENTIALS);
      }
      expectError(await appLogin(client1, WRONG_PASSWORD), 429, ErrorCode.RATE_LIMITED);
      expectError(
        await appLogin(client1, WRONG_PASSWORD, { 'X-Forwarded-For': SPOOFED_IP }),
        429,
        ErrorCode.RATE_LIMITED,
      );
      expectError(await appLogin(client1, DEFAULT_CLIENT_PASSWORD), 429, ErrorCode.RATE_LIMITED);

      const other = await appLogin(client2, DEFAULT_CLIENT_PASSWORD);
      expect(other.status).toBe(200);
      expect(typeof (JSON.parse(other.body) as { sessionToken?: unknown }).sessionToken).toBe(
        'string',
      );
    });

    it('throttles the 301st request of client 1 within the minute while client 2 is still served', async () => {
      const path = '/api/admin/auth/forgot-password/status';
      // Mọi request /api/* của client 1 từ đầu (kể cả các lượt đăng nhập) chung một ngân sách.
      const remaining = THROTTLE_LIMIT - client1.apiRequests;
      expect(remaining).toBeGreaterThan(0);
      const statuses = await client1.repeat(path, remaining);
      expect(statuses).toHaveLength(remaining);
      expect(statuses.filter((status) => status !== 200)).toEqual([]);
      expect(client1.apiRequests).toBe(THROTTLE_LIMIT);

      const elapsed = Date.now() - (client1.firstApiRequestAt ?? 0);
      if (elapsed > THROTTLE_WINDOW_MS - 5_000) {
        throw new Error(
          `300 request của client 1 mất ${elapsed} ms, quá gần một phút: lượt 301 có thể rơi sang ` +
            'cửa sổ throttler mới. Chạy lại khi máy rảnh hơn.',
        );
      }

      const limited = await client1.request(path);
      expectError(limited, 429, ErrorCode.RATE_LIMITED);
      expect(limited.headers['retry-after']).toBeDefined();
      expectError(
        await client1.request(path, { headers: { 'X-Forwarded-For': SPOOFED_IP } }),
        429,
        ErrorCode.RATE_LIMITED,
      );

      const other = await client2.request(path);
      expect(other.status).toBe(200);
    });

    it('logs the client IP of every request, never the IP of Caddy', async () => {
      const expected = client1.apiRequests + client2.apiRequests;
      const lines = await waitForRequestLines(stream, expected);
      expect(lines).toHaveLength(expected);

      for (const client of [client1, client2]) {
        expect(lines.filter((line) => requestOf(line).remoteAddress === client.ip)).toHaveLength(
          client.apiRequests,
        );
        // Đối chiếu từng phản hồi có X-Request-Id với dòng log của nó.
        for (const requestId of client.requestIds) {
          const line = lines.find((l) => l.requestId === requestId);
          expect(line && requestOf(line).remoteAddress).toBe(client.ip);
        }
      }

      // Mọi dòng có request (kể cả log ứng dụng trong request) ghi IP client, không ghi cổng.
      for (const line of stream.lines().filter((l) => typeof l.req === 'object')) {
        expect([CLIENT_1_IP, CLIENT_2_IP]).toContain(requestOf(line).remoteAddress);
        expect(requestOf(line)).not.toHaveProperty('remotePort');
      }
      for (const raw of stream.rawLines()) {
        expect(raw).not.toContain(CADDY_IP);
      }
    });
  });
});
