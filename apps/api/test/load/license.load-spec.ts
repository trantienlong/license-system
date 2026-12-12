import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CLIENT_HEADER, type LicenseCheckResponse } from '@license-system/shared';
import autocannon from 'autocannon';
import { hashSessionToken } from '../../src/common/auth/client-request';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createAdminUser } from '../support/admin-users';
import { createAnnouncement } from '../support/announcements';
import { createAppVersion, setAppSettings } from '../support/app-versions';
import { createTestApp } from '../support/create-test-app';
import { decodeLicense } from '../support/license-envelope';
import { createPlan } from '../support/sales-data';

/**
 * Đo tải check / heartbeat (Story 3.3 TCCN 10, NFR-02): 50 request / giây trong 60 giây trên
 * postgres-test, p95 < 300 ms, không có phản hồi nào khác 200. Chạy riêng bằng
 * `pnpm --filter api test:load`, không nằm trong `pnpm test` hay `test:e2e`.
 *
 * Giới hạn tần suất vẫn bật: 200 phiên xoay vòng (mỗi phiên 15 request / phút < 30) và 20 giá trị
 * `X-Forwarded-For`, 10 phiên mỗi IP (150 request / phút / IP < 300).
 */
const SESSIONS = 200;
const IPS = 20;
const RATE = 50;
const DURATION_SEC = 60;
const MIN_REQUESTS = 2_900;
const P95_LIMIT_MS = 300;
/** Thời gian chờ request đang xử lý chạy xong trước khi đóng app (lớn hơn nhiều so với p99). */
const DRAIN_MS = 2_000;
const DAY_MS = 86_400_000;

interface LoadSession {
  token: string;
  fingerprint: string;
  ip: string;
}

/**
 * `@types/autocannon` 7.12.7 khai báo sự kiện `response` là `(statusCode, resBytes, responseTime)`,
 * nhưng autocannon 9 phát `(client, statusCode, resBytes, responseTime)` (`lib/run.js`).
 */
type ResponseListener = (
  client: unknown,
  statusCode: number,
  resBytes: number,
  responseTime: number,
) => void;

/** Phân vị theo hạng gần nhất của mảng đã sắp xếp tăng dần. */
function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

/**
 * Khách, thiết bị, phiên cho tải. Khách lẻ dùng gói `plan` (khách chẵn chưa có gói), để truy vấn
 * thông báo (Story 3.5) chạy cả hai nhánh có và không có `PLAN`.
 */
async function seedSessions(prisma: PrismaService, planId: string): Promise<LoadSession[]> {
  const owner = await createAdminUser(prisma, { username: 'load.owner' });
  const expiresAt = new Date(Date.now() + 30 * DAY_MS);
  const rows = Array.from({ length: SESSIONS }, (_, i) => ({
    customerId: randomUUID(),
    deviceId: randomUUID(),
    token: randomBytes(32).toString('base64url'),
    fingerprint: randomBytes(32).toString('hex'),
    ip: `198.18.0.${(i % IPS) + 1}`,
    n: i + 1,
  }));
  await prisma.customer.createMany({
    data: rows.map(({ customerId, n }) => ({
      id: customerId,
      code: `KH8${String(n).padStart(5, '0')}`,
      username: `load${n}`,
      passwordHash: 'not-a-real-hash',
      fullName: `Khách tải ${n}`,
      createdById: owner.id,
      ownerId: owner.id,
      expiresAt,
      currentPlanId: n % 2 === 1 ? planId : null,
    })),
  });
  await prisma.device.createMany({
    data: rows.map(({ customerId, deviceId, fingerprint, n }) => ({
      id: deviceId,
      customerId,
      fingerprintHash: fingerprint,
      name: `Máy tải ${n}`,
    })),
  });
  await prisma.clientSession.createMany({
    data: rows.map(({ customerId, deviceId, token }) => ({
      customerId,
      deviceId,
      tokenHash: hashSessionToken(token),
    })),
  });
  return rows.map(({ token, fingerprint, ip }) => ({ token, fingerprint, ip }));
}

/**
 * Thông báo app (Story 3.5): ba thông báo đang hiệu lực khớp khách (ALL, OWNER của người phụ trách
 * các khách, PLAN của gói khách lẻ) và vài thông báo không khớp (đã tắt, đã hết hạn, đã xóa, OWNER
 * của người khác, PLAN của gói khác), để mỗi request chạy truy vấn `activeFor` có kết quả.
 */
async function seedAnnouncements(
  prisma: PrismaService,
  ownerId: string,
  planId: string,
): Promise<void> {
  const other = await createAdminUser(prisma, { username: 'load.other' });
  const otherPlan = await createPlan(prisma, { name: 'Gói không ai dùng' });
  const past = new Date(Date.now() - DAY_MS);
  const content = 'Thông báo cho bài đo tải.\nDòng thứ hai.';
  for (const input of [
    { target: 'ALL' as const },
    { target: 'OWNER' as const },
    { target: 'PLAN' as const, planId, level: 'WARNING' as const },
    { target: 'ALL' as const, isActive: false },
    { target: 'ALL' as const, endsAt: past },
    { target: 'ALL' as const, deletedAt: past },
    { target: 'OWNER' as const, createdById: other.id },
    { target: 'PLAN' as const, planId: otherPlan.id },
  ]) {
    await createAnnouncement(prisma, { createdById: ownerId, content, ...input });
  }
}

describe('License check / heartbeat load (e2e, NFR-02)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    // autocannon đóng socket ngay khi hết giờ, nhưng các request đang xử lý vẫn chạy và còn truy vấn
    // xếp hàng trong pool `pg`. Đợi chúng xong rồi mới đóng app: không thì pool mở kết nối mới sau
    // khi Jest đã teardown (`require` sau teardown, tiến trình thoát mã 1 dù test xanh).
    await new Promise((resolve) => setTimeout(resolve, DRAIN_MS));
    await app.close();
  });

  it(`serves ${RATE} rps for ${DURATION_SEC} s with p95 < ${P95_LIMIT_MS} ms and only 200`, async () => {
    const prisma = app.get(PrismaService);
    const plan = await createPlan(prisma, { name: 'Gói tải' });
    const sessions = await seedSessions(prisma, plan.id);
    expect(await prisma.clientSession.count({ where: { endedAt: null } })).toBe(SESSIONS);
    const owner = await prisma.adminUser.findFirstOrThrow({ where: { username: 'load.owner' } });
    await seedAnnouncements(prisma, owner.id, plan.id);
    // Cấu hình phiên bản (Story 3.4): mỗi request đọc thêm nhóm `app` và dòng của bản mới nhất.
    await createAppVersion(prisma, { version: '1.2.0' });
    await createAppVersion(prisma, { version: '1.4.0', releaseNotes: 'Bản mới nhất.' });
    await setAppSettings(prisma, { latestVersion: '1.4.0', minSupportedVersion: '1.2.0' });
    const { port } = app.getHttpServer().address() as AddressInfo;

    // Kiểm seed: khách lẻ (có gói) nhận ALL, OWNER, PLAN; khách chẵn nhận ALL, OWNER.
    for (const [index, expected] of [
      [0, 3],
      [1, 2],
    ] as const) {
      const session = sessions[index]!;
      const res = await fetch(`http://127.0.0.1:${port}/api/client/license/check`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${session.token}`,
          [CLIENT_HEADER.FINGERPRINT]: session.fingerprint,
          [CLIENT_HEADER.APP_VERSION]: '1.2.0',
          'x-forwarded-for': '198.18.1.1',
        },
        body: JSON.stringify({ nonce: randomBytes(16).toString('base64url') }),
      });
      expect(res.status).toBe(200);
      const { envelope } = (await res.json()) as LicenseCheckResponse;
      const payload = decodeLicense<{ announcements: unknown[] }>(envelope);
      expect(payload.announcements).toHaveLength(expected);
    }

    let sent = 0;
    const instance = autocannon({
      url: `http://127.0.0.1:${port}`,
      connections: 10,
      overallRate: RATE,
      duration: DURATION_SEC,
      requests: [
        {
          method: 'POST',
          path: '/api/client/license/check',
          setupRequest: (req) => {
            // Phiên xoay vòng; mỗi vòng qua 200 phiên đổi check ↔ heartbeat.
            const session = sessions[sent % SESSIONS]!;
            const mode = Math.floor(sent / SESSIONS) % 2 === 0 ? 'check' : 'heartbeat';
            sent += 1;
            return {
              ...req,
              method: 'POST',
              path: `/api/client/license/${mode}`,
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${session.token}`,
                [CLIENT_HEADER.FINGERPRINT]: session.fingerprint,
                [CLIENT_HEADER.APP_VERSION]: '1.2.0',
                'x-forwarded-for': session.ip,
              },
              body: JSON.stringify({ nonce: randomBytes(16).toString('base64url') }),
            };
          },
        },
      ],
    });
    const latencies: number[] = [];
    const statuses = new Map<number, number>();
    const onResponse: ResponseListener = (_client, statusCode, _bytes, responseTime) => {
      latencies.push(responseTime);
      statuses.set(statusCode, (statuses.get(statusCode) ?? 0) + 1);
    };
    (instance as unknown as { on(event: 'response', listener: ResponseListener): void }).on(
      'response',
      onResponse,
    );
    const result = await instance;

    const sorted = [...latencies].sort((a, b) => a - b);
    const stats = {
      requests: latencies.length,
      durationSec: result.duration,
      sessions: SESSIONS,
      statuses: Object.fromEntries(statuses),
      p50Ms: Number(percentile(sorted, 50).toFixed(2)),
      p95Ms: Number(percentile(sorted, 95).toFixed(2)),
      p99Ms: Number(percentile(sorted, 99).toFixed(2)),
      maxMs: Number(sorted.at(-1)!.toFixed(2)),
      errors: result.errors,
      timeouts: result.timeouts,
      non2xx: result.non2xx,
      machine: {
        cpu: `${os.cpus()[0]?.model ?? 'unknown'} × ${os.cpus().length}`,
        ramGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
        node: process.version,
        os: `${os.type()} ${os.release()} ${os.arch()}`,
      },
    };
    console.log(`License load test: ${JSON.stringify(stats, null, 2)}`);

    expect(stats.requests).toBeGreaterThanOrEqual(MIN_REQUESTS);
    expect(stats.statuses).toEqual({ 200: stats.requests });
    expect(result.errors).toBe(0);
    expect(result.timeouts).toBe(0);
    expect(result.non2xx).toBe(0);
    expect(result['5xx']).toBe(0);
    expect(stats.p95Ms).toBeLessThan(P95_LIMIT_MS);
  });
});
