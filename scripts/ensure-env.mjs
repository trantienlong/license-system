// Tạo .env ở gốc repo từ .env.example khi chưa có, để repo vừa clone chạy được `pnpm dev`.
// Không bao giờ ghi đè .env đã có.
import { constants, copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, '.env');
const example = resolve(root, '.env.example');

if (!existsSync(target)) {
  try {
    copyFileSync(example, target, constants.COPYFILE_EXCL);
    console.log('Đã tạo .env từ .env.example');
  } catch (err) {
    // EEXIST: tiến trình khác vừa tạo .env, giữ nguyên.
    if (err?.code !== 'EEXIST') {
      throw err;
    }
  }
}
