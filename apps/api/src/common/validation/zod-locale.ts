import { z } from 'zod';

// Thông điệp lỗi của Zod bằng tiếng Việt (details.fields[].message của VALIDATION_ERROR).
// Import lấy side effect ở đầu app.module.ts; cấu hình là toàn cục cho mọi schema Zod.
z.config(z.locales.vi());
