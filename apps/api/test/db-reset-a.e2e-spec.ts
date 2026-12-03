import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// Cặp với db-reset-b: cả hai ghi vào e2e_probe. Mỗi file chỉ thấy đúng dòng của mình
// thì reset-db.ts đã xóa dữ liệu giữa hai file, bất kể file nào chạy trước.
describe('DB reset between e2e files (a)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it('sees exactly the one row this file wrote', async () => {
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS e2e_probe (id serial PRIMARY KEY, source text NOT NULL)`;
    await prisma.$executeRaw`INSERT INTO e2e_probe (source) VALUES (${'a'})`;

    const rows = await prisma.$queryRaw<{ source: string }[]>`SELECT source FROM e2e_probe`;
    expect(rows).toEqual([{ source: 'a' }]);
  });
});
