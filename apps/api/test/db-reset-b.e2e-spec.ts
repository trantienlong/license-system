import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// Cặp với db-reset-a: xem chú thích ở file đó.
describe('DB reset between e2e files (b)', () => {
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
    await prisma.$executeRaw`INSERT INTO e2e_probe (source) VALUES (${'b'})`;

    const rows = await prisma.$queryRaw<{ source: string }[]>`SELECT source FROM e2e_probe`;
    expect(rows).toEqual([{ source: 'b' }]);
  });
});
