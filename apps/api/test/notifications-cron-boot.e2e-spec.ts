import type { NestExpressApplication } from '@nestjs/platform-express';
import { SchedulerRegistry } from '@nestjs/schedule';
import { VN_ZONE } from '../src/common/time/vnTime';
import { AdminRole, NotificationType } from '../src/generated/prisma/client';
import {
  TOKEN_CLEANUP_CRON,
  TOKEN_CLEANUP_CRON_JOB,
} from '../src/modules/admin-auth/token-cleanup.cron';
import {
  NOTIFICATIONS_CRON,
  NOTIFICATIONS_CRON_JOB,
  NotificationsCron,
} from '../src/modules/notifications/notifications.cron';
import { PrismaService } from '../src/prisma/prisma.service';
import { createAdminUser } from './support/admin-users';
import { createTestApp } from './support/create-test-app';
import { FakeClock } from './support/fake-clock';
import { createCustomer } from './support/sales-data';

/** 08/01/2027 12:00 giờ VN. */
const NOW = new Date('2027-01-08T05:00:00.000Z');
/** 10/01/2027 23:59:59 giờ VN: còn 2 ngày. */
const JAN_10_END = new Date('2027-01-10T16:59:59.000Z');

/*
 * Story 5.1 TCCN 1: lượt chạy khi api khởi động và lịch của hai job. File riêng vì app ở đây bật
 * cron (`cronEnabled: true`): dữ liệu được tạo trước khi app khởi động (client Prisma riêng).
 */
describe('NotificationsCron boot run (e2e)', () => {
  let app: NestExpressApplication | undefined;

  afterAll(async () => {
    if (app) {
      for (const job of app.get(SchedulerRegistry).getCronJobs().values()) {
        await job.stop();
      }
      await app.close();
    }
  });

  it('notifies a customer about to expire right after start, without waiting for the next hour, and schedules both jobs', async () => {
    const seed = new PrismaService();
    let customerId: string;
    let recipients: string[];
    try {
      const [admin, staff] = await Promise.all([
        createAdminUser(seed, { username: 'boot.admin', role: AdminRole.ADMIN }),
        createAdminUser(seed, { username: 'boot.staff' }),
      ]);
      const customer = await createCustomer(seed, { ownerId: staff.id, expiresAt: JAN_10_END });
      customerId = customer.id;
      recipients = [admin.id, staff.id].sort();
    } finally {
      await seed.$disconnect();
    }

    app = await createTestApp({ clock: new FakeClock(NOW), cronEnabled: true });
    const cron = app.get(NotificationsCron);
    expect(cron.bootRun).toBeInstanceOf(Promise);
    await cron.bootRun;

    const rows = await app.get(PrismaService).notification.findMany({
      orderBy: { recipientId: 'asc' },
    });
    expect(rows.map((row) => [row.recipientId, row.type, row.customerId, row.dedupeKey])).toEqual(
      recipients.map((recipientId) => [
        recipientId,
        NotificationType.EXPIRING_SOON,
        customerId,
        `EXPIRING_SOON:${customerId}:${JAN_10_END.toISOString()}`,
      ]),
    );

    const registry = app.get(SchedulerRegistry);
    expect([...registry.getCronJobs().keys()].sort()).toEqual(
      [NOTIFICATIONS_CRON_JOB, TOKEN_CLEANUP_CRON_JOB].sort(),
    );
    const hourly = registry.getCronJob(NOTIFICATIONS_CRON_JOB);
    expect(hourly.cronTime.source).toBe('0 * * * *');
    expect(NOTIFICATIONS_CRON).toBe('0 * * * *');
    expect(hourly.isActive).toBe(true);
    expect(hourly.nextDate().minute).toBe(0);

    const cleanup = registry.getCronJob(TOKEN_CLEANUP_CRON_JOB);
    expect(cleanup.cronTime.source).toBe('0 3 * * *');
    expect(TOKEN_CLEANUP_CRON).toBe('0 3 * * *');
    expect(cleanup.cronTime.timeZone).toBe('Asia/Ho_Chi_Minh');
    expect(cleanup.isActive).toBe(true);
    expect(cleanup.nextDate().setZone(VN_ZONE).toFormat('HH:mm')).toBe('03:00');
  });
});
