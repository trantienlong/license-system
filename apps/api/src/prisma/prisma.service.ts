import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Kết nối lười: không gọi $connect lúc khởi động, kết nối mở ở truy vấn đầu tiên.
 * Nhờ vậy api vẫn lên (và /api/health vẫn trả ok) khi DB chưa sẵn sàng.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
