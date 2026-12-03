const DEFAULT_PG_PORT = '5432';

/** Rút gọn URL Postgres về host:port/db để so hai URL có trỏ cùng một DB không. */
function dbIdentity(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const normalizedHost = host === '127.0.0.1' || host === '::1' ? 'localhost' : host;
    return `${normalizedHost}:${parsed.port || DEFAULT_PG_PORT}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/**
 * Lấy URL DB cho e2e từ env. Ném lỗi khi thiếu TEST_DATABASE_URL, hoặc khi nó trỏ cùng DB
 * với DATABASE_URL (e2e xóa sạch schema public, không được chạm DB dev).
 */
export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const testUrl = env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      'Thiếu biến TEST_DATABASE_URL nên e2e dừng trước khi chạm DB. ' +
        'Cách sửa: thêm TEST_DATABASE_URL vào .env ở gốc repo (xem .env.example), ' +
        'hoặc chạy: TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test pnpm --filter api test:e2e',
    );
  }

  const devUrl = env.DATABASE_URL?.trim();
  if (devUrl && dbIdentity(devUrl) === dbIdentity(testUrl)) {
    throw new Error(
      'TEST_DATABASE_URL trỏ cùng DB với DATABASE_URL nên e2e dừng, không xóa schema. ' +
        'E2E xóa sạch schema public, nên TEST_DATABASE_URL phải trỏ tới DB test riêng ' +
        '(service postgres-test, cổng 5433).',
    );
  }

  return testUrl;
}
