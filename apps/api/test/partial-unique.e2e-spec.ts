import { AdminRole, DiscountType } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';

// Username và mã giảm giá chỉ duy nhất trong bản ghi chưa xóa (index một phần, architecture mục 5).
describe('partial unique indexes (e2e)', () => {
  let prisma: PrismaService;
  let ownerId: string;
  let customerSeq = 0;

  beforeAll(async () => {
    prisma = new PrismaService();
    const owner = await prisma.adminUser.create({
      data: { username: 'owner', passwordHash: 'x', fullName: 'Chủ khách', role: AdminRole.STAFF },
    });
    ownerId = owner.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const createAdminUser = (username: string, deletedAt: Date | null) =>
    prisma.adminUser.create({
      data: {
        username,
        passwordHash: 'x',
        fullName: 'Nhân viên',
        role: AdminRole.STAFF,
        deletedAt,
      },
    });

  const createCustomer = (username: string, deletedAt: Date | null) => {
    customerSeq += 1;
    return prisma.customer.create({
      data: {
        code: `KH${String(customerSeq).padStart(6, '0')}`,
        username,
        passwordHash: 'x',
        fullName: 'Khách',
        createdById: ownerId,
        ownerId,
        deletedAt,
      },
    });
  };

  const createDiscountCode = (code: string, deletedAt: Date | null) =>
    prisma.discountCode.create({
      data: { code, type: DiscountType.PERCENT, value: 10, deletedAt },
    });

  it.each([
    { field: 'AdminUser.username', value: 'an', create: createAdminUser },
    { field: 'Customer.username', value: 'an', create: createCustomer },
    // Mã giảm giá lưu chữ hoa.
    { field: 'DiscountCode.code', value: 'AN', create: createDiscountCode },
  ])(
    '$field: reuses a soft-deleted value once, rejects a second active one',
    async ({ value, create }) => {
      await create(value, new Date('2026-12-01T00:00:00Z'));

      await expect(create(value, null)).resolves.toMatchObject({ deletedAt: null });

      await expect(create(value, null)).rejects.toMatchObject({ code: 'P2002' });
    },
  );
});
