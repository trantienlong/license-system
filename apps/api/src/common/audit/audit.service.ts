import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { type AuditEntry, buildAuditLogData } from './audit-record';
import { currentRequest } from './request-context';

/** Client ghi được nhật ký: `PrismaService` hoặc client của một transaction đang chạy. */
export type AuditDb = Pick<Prisma.TransactionClient, 'auditLog'>;

/**
 * Ghi nhật ký thao tác (FR-120, AGENTS.md quy tắc 7). Mọi thao tác thay đổi dữ liệu gọi `log`.
 * Actor, IP, user agent lấy từ request đang chạy (`RequestContextMiddleware`), không cần truyền.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ghi một dòng. `db` là client của transaction đang chạy, để nhật ký ghi chung (và rollback
   * chung) với thao tác; bỏ qua thì ghi riêng bằng `PrismaService`.
   */
  async log(entry: AuditEntry, db: AuditDb = this.prisma): Promise<void> {
    await db.auditLog.create({ data: buildAuditLogData(entry, currentRequest() ?? null) });
  }
}
