import { PrismaService } from '../src/prisma/prisma.service';

// Kiểm tra migration đầu tiên (globalSetup đã áp lên DB test) khớp architecture mục 5.
// Bỏ qua _prisma_migrations và e2e_probe (bảng thăm dò của db-reset-a|b).

const MODELS = [
  'AdminUser',
  'Announcement',
  'AppVersion',
  'AuditLog',
  'ClientSession',
  'Counter',
  'Customer',
  'Device',
  'DiscountCode',
  'LoginEvent',
  'Notification',
  'Order',
  'PasswordResetToken',
  'Plan',
  'RefreshToken',
  'Setting',
  'TrialDeviceUsage',
  'UsageDaily',
];

const ENUMS = [
  'AdminRole',
  'AnnouncementLevel',
  'AnnouncementTarget',
  'DiscountType',
  'DurationUnit',
  'LoginResult',
  'NotificationType',
  'OrderStatus',
  'OrderType',
  'PaymentMethod',
  'SessionEndReason',
];

// Index sinh từ @unique, @@unique, @@index của mục 5 (tên lấy trong migration.sql).
const INDEXES = [
  'RefreshToken_tokenHash_key',
  'PasswordResetToken_tokenHash_key',
  'Customer_code_key',
  'Customer_ownerId_deletedAt_idx',
  'Customer_expiresAt_idx',
  'Order_transferCode_key',
  'Order_receiptNo_key',
  'Order_customerId_createdAt_idx',
  'Order_status_paidAt_idx',
  'Order_createdById_paidAt_idx',
  'Order_creditedToId_paidAt_idx',
  'Device_customerId_fingerprintHash_key',
  'ClientSession_tokenHash_key',
  'ClientSession_customerId_endedAt_idx',
  'ClientSession_lastHeartbeatAt_idx',
  'LoginEvent_createdAt_idx',
  'LoginEvent_customerId_createdAt_idx',
  'UsageDaily_date_idx',
  'Notification_recipientId_readAt_createdAt_idx',
  'Notification_recipientId_dedupeKey_key',
  'AppVersion_version_key',
  'AuditLog_createdAt_idx',
  'AuditLog_entityType_entityId_idx',
  'AuditLog_customerId_createdAt_idx',
  'AuditLog_actorId_createdAt_idx',
];

const PARTIAL_UNIQUE_INDEXES = [
  { name: 'AdminUser_username_active_key', table: 'AdminUser', column: 'username' },
  { name: 'Customer_username_active_key', table: 'Customer', column: 'username' },
  { name: 'DiscountCode_code_active_key', table: 'DiscountCode', column: 'code' },
];

const IGNORED_TABLES = new Set(['_prisma_migrations', 'e2e_probe']);

describe('initial migration schema (e2e)', () => {
  let prisma: PrismaService;

  beforeAll(() => {
    prisma = new PrismaService();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates exactly the 18 model tables', async () => {
    const rows = await prisma.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    const tables = rows.map((r) => r.tablename).filter((t) => !IGNORED_TABLES.has(t));
    expect(tables).toHaveLength(MODELS.length);
    expect(new Set(tables)).toEqual(new Set(MODELS));
  });

  it('creates exactly the 11 enums', async () => {
    const rows = await prisma.$queryRaw<{ typname: string }[]>`
      SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typtype = 'e'`;
    expect(rows).toHaveLength(ENUMS.length);
    expect(new Set(rows.map((r) => r.typname))).toEqual(new Set(ENUMS));
  });

  it('creates every index from @unique, @@unique and @@index', async () => {
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
    const names = rows.map((r) => r.indexname);
    expect(names).toEqual(expect.arrayContaining(INDEXES));
  });

  it.each(PARTIAL_UNIQUE_INDEXES)(
    'creates partial unique index $name WHERE "deletedAt" IS NULL',
    async ({ name, table, column }) => {
      const rows = await prisma.$queryRaw<{ tablename: string; indexdef: string }[]>`
        SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = ${name}`;
      expect(rows).toHaveLength(1);
      expect(rows[0].tablename).toBe(table);
      expect(rows[0].indexdef).toContain('CREATE UNIQUE INDEX');
      // Postgres chỉ đặt tên cột trong ngoặc kép khi cần (tên chữ thường thì không).
      expect(rows[0].indexdef).toContain(`USING btree (${column})`);
      expect(rows[0].indexdef).toContain('WHERE ("deletedAt" IS NULL)');
    },
  );

  it.each(PARTIAL_UNIQUE_INDEXES)(
    'has only the partial unique index on $table ($column), no full @unique',
    async ({ name, table, column }) => {
      const rows = await prisma.$queryRaw<{ indexname: string; partial: boolean }[]>`
        SELECT ic.relname AS indexname, i.indpred IS NOT NULL AS partial
        FROM pg_index i
        JOIN pg_class ic ON ic.oid = i.indexrelid
        JOIN pg_class tc ON tc.oid = i.indrelid
        JOIN pg_namespace n ON n.oid = tc.relnamespace
        JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = ANY (i.indkey)
        WHERE n.nspname = 'public' AND tc.relname = ${table} AND i.indisunique AND a.attname = ${column}`;
      expect(rows).toEqual([{ indexname: name, partial: true }]);
    },
  );

  it('creates sequence customer_code_seq', async () => {
    const rows = await prisma.$queryRaw<{ sequence_name: string }[]>`
      SELECT sequence_name FROM information_schema.sequences
      WHERE sequence_schema = 'public' AND sequence_name = 'customer_code_seq'`;
    expect(rows).toHaveLength(1);
  });

  it('has no timestamp without time zone column', async () => {
    const rows = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'`;
    expect(rows).toEqual([]);
  });

  it('stores every model timestamptz column with millisecond precision', async () => {
    const rows = await prisma.$queryRaw<
      { table_name: string; column_name: string; datetime_precision: number | bigint }[]
    >`
      SELECT table_name, column_name, datetime_precision FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'timestamp with time zone'`;
    const modelTables = new Set(MODELS);
    const modelColumns = rows.filter((r) => modelTables.has(r.table_name));
    // 52 trường DateTime trong mục 5, trừ UsageDaily.date (@db.Date).
    expect(modelColumns).toHaveLength(51);
    const wrongPrecision = modelColumns
      .filter((r) => Number(r.datetime_precision) !== 3)
      .map((r) => `${r.table_name}.${r.column_name}`);
    expect(wrongPrecision).toEqual([]);
  });

  it('stores UsageDaily.date as date', async () => {
    const rows = await prisma.$queryRaw<{ data_type: string }[]>`
      SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'UsageDaily' AND column_name = 'date'`;
    expect(rows).toEqual([{ data_type: 'date' }]);
  });
});
