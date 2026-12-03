import { PrismaService } from '../../src/prisma/prisma.service';

// Chạy trước mỗi file e2e: xóa dữ liệu mọi bảng trong schema public (giữ _prisma_migrations).
// Tên bảng ghép bằng format('%I') phía PostgreSQL, không nối chuỗi ở JS.
beforeAll(async () => {
  const prisma = new PrismaService();
  try {
    await prisma.$executeRaw`
      DO $$
      DECLARE
        t record;
      BEGIN
        FOR t IN
          SELECT tablename FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
        LOOP
          EXECUTE format('TRUNCATE TABLE public.%I RESTART IDENTITY CASCADE', t.tablename);
        END LOOP;
      END
      $$`;
  } finally {
    await prisma.$disconnect();
  }
});
