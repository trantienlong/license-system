import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLIENT_HEADER, ERROR_MESSAGES, ErrorCode } from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AccessTokenService } from '../src/common/auth/access-token.service';
import {
  AdminRole,
  type Customer,
  NotificationType,
  OrderStatus,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAnnouncement } from './support/announcements';
import { createAppVersion } from './support/app-versions';
import { DEFAULT_APP_VERSION, openClientSession } from './support/client-sessions';
import { createTestApp } from './support/create-test-app';
import { realJpeg } from './support/jpeg-images';
import { rgbaPng } from './support/png-images';
import { type RegisteredRoute, fillParams, listRoutes, routeKey } from './support/routes';
import {
  createClientSession,
  createCustomer,
  createDevice,
  createDiscountCode,
  createOrder,
  createPlan,
} from './support/sales-data';
import { type ScopeActors, createScopeActors } from './support/scope-actors';
import { asBuffer, readXlsx } from './support/xlsx';

/*
 * Story 7.2: đầu vào sai không gây 500 (TCCN 2), SQL injection ở ô tìm kiếm (TCCN 4), upload sai
 * loại (TCCN 5). Danh sách route lấy từ router Express của app đầy đủ (`listRoutes`), không gõ tay:
 * route mới tự được quét.
 */

jest.setTimeout(120_000);

let ipCounter = 0;

/** IP riêng cho mỗi request (10.x.y.z): quét hàng nghìn request không chạm 300 lượt / phút / IP. */
function nextIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

/** Route công khai: gọi không kèm token. */
const PUBLIC_ROUTES = new Set([
  'POST /api/admin/auth/login',
  'POST /api/admin/auth/refresh',
  'POST /api/admin/auth/logout',
  'GET /api/admin/auth/forgot-password/status',
  'POST /api/admin/auth/forgot-password',
  'POST /api/admin/auth/reset-password',
  'GET /api/health',
  'POST /api/client/auth/login',
  'GET /api/client/meta',
  'GET /api/client/logo',
]);

/** id sai dạng ở path (Design Notes): chữ, số âm, số rất dài, chuỗi 3000 ký tự. */
const BAD_PARAMS = ['khong-phai-uuid', '-1', '9'.repeat(40), 'a'.repeat(3000)];

/** Query sai của GET: số âm / quá lớn, ngày năm 0000, ngày không có thật, chuỗi rất dài, enum lạ. */
const BAD_QUERIES = [
  'page=-1',
  'page=9007199254740991',
  'pageSize=99999999999',
  'from=0000-01-01',
  'to=2026-13-45',
  'month=0000-00',
  `q=${'x'.repeat(10_000)}`,
  'format=pdf',
  'type=x',
  'limit=-5',
];

/** Body sai của POST / PUT / PATCH (JSON thô): hỏng, mảng, chuỗi, null, rỗng, mọi trường sai kiểu. */
const BAD_BODIES = [
  '{"name":',
  '[]',
  '"x"',
  'null',
  '{}',
  '{"id":{"$ne":null},"amount":-1,"price":1e309,"name":["a"],"customerId":["x"],"planId":7}',
];

interface Outcome {
  request: string;
  status: number;
  body: unknown;
}

/** Thân lỗi đúng định dạng `{ error: { code, message, details } }` (architecture 7). */
function isErrorShape(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const { error } = body as { error?: Record<string, unknown> };
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z_]+$/.test(error.code) &&
    typeof error.message === 'string' &&
    error.message.length > 0 &&
    typeof error.details === 'object' &&
    error.details !== null &&
    Object.keys(error).length === 3
  );
}

/** Phản hồi trượt: 5xx, hoặc lỗi 4xx không đúng định dạng. */
function failed(outcome: Outcome): boolean {
  return outcome.status >= 500 || (outcome.status >= 400 && !isErrorShape(outcome.body));
}

/** Đếm số dòng mọi bảng của schema public (tên bảng ghép bằng `format('%I')` phía PostgreSQL). */
async function tableCounts(prisma: PrismaService): Promise<Record<string, number>> {
  const rows = await prisma.$queryRaw<{ name: string; count: number }[]>`
    SELECT t.tablename AS name,
           (xpath('/row/c/text()',
             query_to_xml(format('SELECT count(*) AS c FROM public.%I', t.tablename),
                          false, true, '')))[1]::text::int AS count
    FROM pg_tables t
    WHERE t.schemaname = 'public' AND t.tablename <> '_prisma_migrations'
    ORDER BY 1`;
  return Object.fromEntries(rows.map((row) => [row.name, Number(row.count)]));
}

/** Mọi file dưới `dir` (đường dẫn tương đối), để thấy upload bị từ chối không ghi file nào. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length))
    .sort();
}

describe('Security: malformed input, SQL injection, uploads (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;
  let adminToken: string;
  let routes: RegisteredRoute[];
  let uploadDir: string;
  /** id thật theo tên tham số của từng nhóm route (`/customers/:id` → khách của A, …). */
  let fixtureIds: Record<string, Record<string, string>>;
  let customersA: Customer[];
  let customersB: Customer[];
  let sessionCustomer: Customer;
  const originalUploadDir = process.env.UPLOAD_DIR;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'license-security-input-e2e-'));
    process.env.UPLOAD_DIR = uploadDir;
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    adminToken = app.get(AccessTokenService).sign(actors.admin.id);
    routes = listRoutes(app);

    const future = new Date(Date.now() + 30 * 86_400_000);
    customersA = await Promise.all(
      [1, 2, 3].map(() => createCustomer(prisma, { ownerId: actors.staffA.id, expiresAt: future })),
    );
    customersB = await Promise.all(
      [1, 2].map(() => createCustomer(prisma, { ownerId: actors.staffB.id, expiresAt: future })),
    );
    sessionCustomer = await createCustomer(prisma, {
      ownerId: actors.staffA.id,
      expiresAt: future,
      firstActivatedAt: new Date(),
    });
    const [plan, discountCode, appVersion, announcement, staff, trashed] = await Promise.all([
      createPlan(prisma, { name: 'Gói quét' }),
      createDiscountCode(prisma, { code: 'QUET10' }),
      createAppVersion(prisma, { version: '1.0.0' }),
      createAnnouncement(prisma, { createdById: actors.admin.id, target: 'ALL' }),
      prisma.adminUser.create({
        data: {
          username: 'quet.staff',
          passwordHash: 'not-a-real-hash',
          fullName: 'Nhân viên quét',
          role: AdminRole.STAFF,
        },
      }),
      createCustomer(prisma, { ownerId: actors.staffA.id, deletedAt: new Date() }),
    ]);
    const customer = customersA[0]!;
    const [order, orderToCancel] = await Promise.all(
      [1, 2].map(() =>
        createOrder(prisma, {
          customerId: customer.id,
          createdById: actors.staffA.id,
          status: OrderStatus.PENDING,
        }),
      ),
    );
    const device = await createDevice(prisma, { customerId: customer.id });
    const session = await createClientSession(prisma, {
      customerId: customer.id,
      deviceId: device.id,
    });
    const notification = await prisma.notification.create({
      data: {
        recipientId: actors.admin.id,
        type: NotificationType.SYSTEM,
        title: 'Thông báo quét',
        body: 'Nội dung',
        dedupeKey: 'QUET:admin',
      },
    });
    fixtureIds = {
      // Hủy đơn với `{}` thành công: đơn riêng, để các route sau của đơn vẫn thấy đơn chờ.
      '/api/admin/orders/:id/cancel': { id: orderToCancel!.id },
      '/api/admin/announcements/': { id: announcement.id },
      '/api/admin/app-versions/': { id: appVersion.id },
      '/api/admin/customers/': { id: customer.id, deviceId: device.id, sessionId: session.id },
      '/api/admin/discount-codes/': { id: discountCode.id },
      '/api/admin/notifications/': { id: notification.id },
      '/api/admin/orders/': { id: order!.id },
      '/api/admin/plans/': { id: plan.id },
      '/api/admin/staff/': { id: staff.id },
      '/api/admin/trash/': { type: 'customer', id: trashed.id },
    };
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    if (originalUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = originalUploadDir;
    }
  });

  /** Path của route với tham số là id thật của fixture (route ảnh / PDF: một UUID không tồn tại). */
  function realPath(route: RegisteredRoute): string {
    const ids =
      Object.entries(fixtureIds).find(([prefix]) => route.path.startsWith(prefix))?.[1] ?? {};
    const binary = /\.(png|pdf)$|receipt-image$/.test(route.path);
    return route.path
      .split('/')
      .map((part) => {
        if (!part.startsWith(':')) {
          return part;
        }
        const name = part.slice(1);
        return binary && name === 'id'
          ? '00000000-0000-4000-8000-000000000000'
          : (ids[name] ?? '00000000-0000-4000-8000-000000000000');
      })
      .join('/');
  }

  /**
   * Gửi request với quyền phù hợp: route công khai không token; Client API cần phiên dùng một phiên
   * mới mỗi request (đăng xuất, đổi mật khẩu không làm hỏng request sau); còn lại token ADMIN.
   */
  async function send(route: RegisteredRoute, url: string, rawBody?: string): Promise<Outcome> {
    const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    let req = request(app.getHttpServer())[method](url).set('X-Forwarded-For', nextIp());
    if (PUBLIC_ROUTES.has(routeKey(route))) {
      // Không token.
    } else if (route.path.startsWith('/api/client/')) {
      const opened = await openClientSession(prisma, { customerId: sessionCustomer.id });
      req = req
        .set('Authorization', `Bearer ${opened.token}`)
        .set(CLIENT_HEADER.FINGERPRINT, opened.fingerprint)
        .set(CLIENT_HEADER.APP_VERSION, DEFAULT_APP_VERSION);
    } else {
      req = req.set('Authorization', `Bearer ${adminToken}`);
    }
    if (rawBody !== undefined) {
      req = req.set('Content-Type', 'application/json').send(rawBody);
    }
    const res = await req;
    const shortUrl = url.length > 120 ? `${url.slice(0, 117)}...` : url;
    const label = rawBody === undefined ? '' : ` body ${rawBody.slice(0, 40)}`;
    return {
      request: `${route.method} ${shortUrl}${label}`,
      status: res.status,
      body: res.body as unknown,
    };
  }

  /** Mọi biến thể sai của một route (Design Notes của plan). */
  async function sweep(route: RegisteredRoute): Promise<Outcome[]> {
    const outcomes: Outcome[] = [];
    const hasBody = ['POST', 'PUT', 'PATCH'].includes(route.method);
    if (route.path.includes('/:')) {
      for (const value of BAD_PARAMS) {
        outcomes.push(await send(route, fillParams(route.path, value), hasBody ? '{}' : undefined));
      }
    }
    if (route.method === 'GET') {
      for (const query of BAD_QUERIES) {
        outcomes.push(await send(route, `${realPath(route)}?${query}`));
      }
    }
    if (hasBody) {
      for (const body of BAD_BODIES) {
        outcomes.push(await send(route, realPath(route), body));
      }
    }
    return outcomes;
  }

  describe('malformed input never answers 5xx (TCCN 2)', () => {
    it('sweeps more than 100 registered routes', () => {
      expect(routes.length).toBeGreaterThan(100);
    });

    // Một test cho mọi route: danh sách route chỉ có sau khi app được dựng (beforeAll).
    it('answers every malformed variant of every route below 500 in the error format', async () => {
      const failures: Outcome[] = [];
      let total = 0;
      for (const route of routes) {
        const outcomes = await sweep(route);
        total += outcomes.length;
        failures.push(...outcomes.filter(failed));
      }

      expect(failures).toEqual([]);
      expect(total).toBeGreaterThan(900);
    });

    it('answers 400 VALIDATION_ERROR for the year 0000 in the audit log filter', async () => {
      for (const query of ['from=0000-01-01', 'to=0001-12-31', 'from=0999-12-31']) {
        const res = await actors.asAdmin().get(`/api/admin/audit-logs?${query}`);
        expect(res.status).toBe(400);
        expect((res.body as { error: { code: string } }).error.code).toBe(
          ErrorCode.VALIDATION_ERROR,
        );
      }
    });

    it('answers 400 for a payment date or an announcement time in the year 0000', async () => {
      const { id: orderId } = await createOrder(prisma, {
        customerId: customersA[2]!.id,
        createdById: actors.staffA.id,
        status: OrderStatus.PENDING,
      });
      const confirm = await actors.asAdmin().post(`/api/admin/orders/${orderId}/confirm`).send({
        amountReceived: 100_000,
        paymentMethod: 'CASH',
        paidAt: '0000-01-08T05:00:00.000Z',
      });
      const announcement = await actors.asAdmin().post('/api/admin/announcements').send({
        title: 'Năm 0000',
        content: 'Nội dung',
        level: 'INFO',
        target: 'ALL',
        startsAt: '0000-01-01T00:00:00Z',
      });

      for (const res of [confirm, announcement]) {
        expect(res.status).toBe(400);
        expect((res.body as { error: { code: string } }).error.code).toBe(
          ErrorCode.VALIDATION_ERROR,
        );
      }
    });

    it.each([
      ['the logo under another field name', '/api/admin/settings/company/logo', 'khac', 1],
      ['two logo files', '/api/admin/settings/company/logo', 'file', 2],
      ['the receipt under another field name', 'confirm', 'anh', 1],
      ['two receipt files', 'confirm', 'receiptImage', 2],
    ])('answers 400 for %s', async (_name, target, field, count) => {
      // Đơn chờ mới: bước quét ở trên đã hủy đơn của fixture (`POST /orders/:id/cancel` với `{}`).
      const { id: orderId } = await createOrder(prisma, {
        customerId: customersA[2]!.id,
        createdById: actors.staffA.id,
        status: OrderStatus.PENDING,
      });
      const url = target === 'confirm' ? `/api/admin/orders/${orderId}/confirm` : target;
      let req = actors.asAdmin().post(url);
      if (target === 'confirm') {
        req = req.field('amountReceived', '100000').field('paymentMethod', 'CASH');
      }
      for (let i = 0; i < count; i++) {
        req = req.attach(field, rgbaPng(), `anh-${i}.png`);
      }
      const res = await req;

      expect(res.status).toBe(400);
      expect(isErrorShape(res.body)).toBe(true);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.status).toBe(OrderStatus.PENDING);
    });
  });

  describe('SQL injection in the customer search (TCCN 4)', () => {
    const INJECTIONS = ["' OR '1'='1", '%', '_', '\\', `'; DROP TABLE "Customer"; --`, '$1'];

    it('finds no row for each injection string, as staff A and as ADMIN, JSON and xlsx', async () => {
      const before = await tableCounts(prisma);

      for (const q of INJECTIONS) {
        for (const client of [actors.asStaff(actors.staffA), actors.asAdmin()]) {
          const url = `/api/admin/customers?q=${encodeURIComponent(q)}`;
          const json = await client.get(url);
          expect({ q, status: json.status, body: json.body as unknown }).toEqual({
            q,
            status: 200,
            body: expect.objectContaining({ items: [], total: 0 }) as unknown,
          });

          const file = await asBuffer(client.get(`${url}&format=xlsx`));
          expect(file.status).toBe(200);
          expect((await readXlsx(file.body)).rows).toEqual([]);
        }
      }

      expect(await tableCounts(prisma)).toEqual(before);
      expect(before.Customer).toBeGreaterThan(0);
    });

    it('never shows staff A a customer of staff B', async () => {
      const res = await actors.asStaff(actors.staffA).get('/api/admin/customers?q=Kh&pageSize=100');
      const ids = (res.body as { items: { id: string }[] }).items.map((item) => item.id);

      expect(res.status).toBe(200);
      expect(ids.length).toBeGreaterThanOrEqual(customersA.length);
      for (const customer of customersB) {
        expect(ids).not.toContain(customer.id);
      }
      const all = await actors.asAdmin().get('/api/admin/customers?q=Kh&pageSize=100');
      const allIds = (all.body as { items: { id: string }[] }).items.map((item) => item.id);
      for (const customer of [...customersA, ...customersB]) {
        expect(allIds).toContain(customer.id);
      }
    });
  });

  describe('uploads of the wrong type (TCCN 5)', () => {
    const LOGO_URL = '/api/admin/settings/company/logo';

    /** File sai loại: văn bản đổi tên `.png`, GIF, SVG có script, PDF. */
    const WRONG_FILES: [string, Buffer, string, string][] = [
      ['text renamed .png', Buffer.from('day la van ban, khong phai anh'), 'anh.png', 'image/png'],
      [
        'GIF',
        Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(32, 1)]),
        'anh.gif',
        'image/gif',
      ],
      [
        'SVG with a script',
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.cookie)</script></svg>',
        ),
        'anh.svg',
        'image/svg+xml',
      ],
      ['PDF', Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n'), 'anh.pdf', 'application/pdf'],
    ];

    /** PNG (đúng magic bytes) dài `size` byte. */
    function bigPng(size: number): Buffer {
      const data = Buffer.alloc(size, 0);
      rgbaPng().copy(data);
      return data;
    }

    async function pendingOrder(): Promise<string> {
      const order = await createOrder(prisma, {
        customerId: customersA[1]!.id,
        createdById: actors.staffA.id,
        status: OrderStatus.PENDING,
      });
      return order.id;
    }

    function confirm(orderId: string) {
      return actors
        .asAdmin()
        .post(`/api/admin/orders/${orderId}/confirm`)
        .field('amountReceived', '100000')
        .field('paymentMethod', 'BANK_TRANSFER');
    }

    it.each(WRONG_FILES)(
      'rejects a %s as logo and as receipt with 400, writing no file',
      async (_name, data, filename, contentType) => {
        const filesBefore = await filesUnder(uploadDir);
        const orderId = await pendingOrder();

        const logo = await actors.asAdmin().post(LOGO_URL).attach('file', data, {
          filename,
          contentType,
        });
        const receipt = await confirm(orderId).attach('receiptImage', data, {
          filename,
          contentType,
        });

        for (const res of [logo, receipt]) {
          expect(res.status).toBe(400);
          expect((res.body as { error: { code: string } }).error.code).toBe(
            ErrorCode.VALIDATION_ERROR,
          );
        }
        const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
        expect(order.status).toBe(OrderStatus.PENDING);
        expect(order.receiptImageKey).toBeNull();
        expect(await filesUnder(uploadDir)).toEqual(filesBefore);
        const company = await prisma.setting.findUnique({ where: { key: 'company' } });
        expect((company?.value as { logoKey?: string } | undefined)?.logoKey ?? null).toBeNull();
      },
    );

    it('rejects a logo over 1 MB and a receipt over 5 MB with 413, writing no file', async () => {
      const filesBefore = await filesUnder(uploadDir);
      const orderId = await pendingOrder();

      const logo = await actors
        .asAdmin()
        .post(LOGO_URL)
        .attach('file', bigPng(1_048_576 + 1), 'logo.png');
      const receipt = await confirm(orderId).attach(
        'receiptImage',
        bigPng(5_242_880 + 1),
        'bien-lai.png',
      );

      for (const res of [logo, receipt]) {
        expect(res.status).toBe(413);
        expect(res.body).toEqual({
          error: {
            code: ErrorCode.PAYLOAD_TOO_LARGE,
            message: ERROR_MESSAGES[ErrorCode.PAYLOAD_TOO_LARGE],
            details: {},
          },
        });
      }
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.status).toBe(OrderStatus.PENDING);
      expect(await filesUnder(uploadDir)).toEqual(filesBefore);
    });

    it('accepts a real JPEG sent with a wrong Content-Type, by its magic bytes', async () => {
      const orderId = await pendingOrder();

      const logo = await actors.asAdmin().post(LOGO_URL).attach('file', realJpeg(), {
        filename: 'logo.txt',
        contentType: 'text/plain',
      });
      const receipt = await confirm(orderId).attach('receiptImage', realJpeg(), {
        filename: 'bien-lai.txt',
        contentType: 'text/plain',
      });

      expect(logo.status).toBe(200);
      expect((logo.body as { logoKey: string }).logoKey).toMatch(/\.jpg$/);
      expect(receipt.status).toBe(200);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      expect(order.status).toBe(OrderStatus.COMPLETED);
      expect(order.receiptImageKey).toMatch(/\.jpg$/);
      const files = await filesUnder(uploadDir);
      expect(files.filter((file) => file.endsWith('.jpg'))).toHaveLength(2);
    });
  });
});
