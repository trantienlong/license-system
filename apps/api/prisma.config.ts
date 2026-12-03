import { defineConfig } from 'prisma/config';

// Không dùng env('DATABASE_URL'): hàm đó làm `prisma generate` lỗi khi chưa có biến.
// Prisma 7 không tự nạp .env; lệnh cần DB thì truyền DATABASE_URL qua môi trường.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL },
});
