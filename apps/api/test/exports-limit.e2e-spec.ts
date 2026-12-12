import {
  AuditAction,
  AuditEntityType,
  ERROR_MESSAGES,
  EXPORT_MAX_ROWS,
} from '@license-system/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { type ScopeActors, createScopeActors } from './support/scope-actors';
import { XLSX_TYPE, asBuffer, column, jsonBody, readXlsx } from './support/xlsx';

/*
 * Giới hạn 50.000 dòng của file xuất (Story 6.1 TCCN 4). Nhật ký sinh bằng `INSERT … SELECT
 * generate_series` (nhanh hơn gọi API): 50.000 dòng `STAFF_CREATE` và một dòng `STAFF_UPDATE`. Không
 * lọc thì khớp 50.001 dòng (413), lọc `action=STAFF_CREATE` thì khớp đúng 50.000 dòng (file đủ dòng).
 */

// Ghi và đọc lại file 50.000 dòng mất vài giây; máy bận thì lâu hơn.
jest.setTimeout(180_000);

const AUDIT_URL = '/api/admin/audit-logs';
/** 2026-12-03T17:30:00Z = 00:30 ngày 04/12/2026 giờ VN. */
const NOW = new Date('2026-12-03T17:30:00.000Z');
/** Mốc của dòng đầu tiên; mỗi dòng sau thêm một giây. */
const BASE = new Date('2026-11-01T00:00:00.000Z');

describe('Excel export limit (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let actors: ScopeActors;

  beforeAll(async () => {
    app = await createTestApp({ clock: new FakeClock(NOW) });
    prisma = app.get(PrismaService);
    actors = await createScopeActors(app);
    const insert = (action: string, count: number, from: number) => prisma.$executeRaw`
      INSERT INTO "AuditLog" ("action", "entityType", "entityId", "createdAt")
      SELECT ${action}, ${AuditEntityType.ADMIN_USER}, 'limit-' || g,
             ${BASE}::timestamptz + make_interval(secs => g)
      FROM generate_series(${from}::int, ${from + count - 1}::int) AS g`;
    expect(await insert(AuditAction.STAFF_CREATE, EXPORT_MAX_ROWS, 1)).toBe(EXPORT_MAX_ROWS);
    expect(await insert(AuditAction.STAFF_UPDATE, 1, EXPORT_MAX_ROWS + 1)).toBe(1);
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 413 EXPORT_TOO_LARGE in JSON, without a file, when 50.001 rows match', async () => {
    const res = await asBuffer(actors.asAdmin().get(`${AUDIT_URL}?format=xlsx`));

    expect(res.status).toBe(413);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(jsonBody(res)).toEqual({
      error: {
        code: 'EXPORT_TOO_LARGE',
        message: ERROR_MESSAGES.EXPORT_TOO_LARGE,
        details: { limit: 50_000 },
      },
    });
  });

  it('sends every one of exactly 50.000 matching rows, newest first', async () => {
    const res = await asBuffer(
      actors.asAdmin().get(`${AUDIT_URL}?action=${AuditAction.STAFF_CREATE}&format=xlsx`),
    );

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(XLSX_TYPE);
    const sheet = await readXlsx(res.body);
    expect(sheet.rows).toHaveLength(50_000);
    const entityIds = column(sheet, 'Mã đối tượng');
    expect(entityIds[0]).toBe('limit-50000');
    expect(entityIds[49_999]).toBe('limit-1');
    expect(new Set(entityIds).size).toBe(50_000);
  });
});
