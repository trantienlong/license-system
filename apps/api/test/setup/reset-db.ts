import { PrismaService } from '../../src/prisma/prisma.service';

// Chạy trước mỗi file e2e: xóa dữ liệu mọi bảng trong schema public (giữ _prisma_migrations), rồi
// đưa mọi sequence của schema về đầu. RESTART IDENTITY chỉ reset sequence gắn với cột; sequence
// đứng riêng như customer_code_seq cần ALTER SEQUENCE để mỗi file bắt đầu ở KH000001.
// Tên bảng, sequence ghép bằng format('%I') phía PostgreSQL, không nối chuỗi ở JS.
beforeAll(async () => {
  const prisma = new PrismaService();
  try {
    await prisma.$executeRaw`
      DO $$
      DECLARE
        t record;
        s record;
      BEGIN
        FOR t IN
          SELECT tablename FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
        LOOP
          EXECUTE format('TRUNCATE TABLE public.%I RESTART IDENTITY CASCADE', t.tablename);
        END LOOP;
        FOR s IN
          SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'
        LOOP
          EXECUTE format('ALTER SEQUENCE public.%I RESTART', s.sequencename);
        END LOOP;
      END
      $$`;
  } finally {
    await prisma.$disconnect();
  }
});
