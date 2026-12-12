// Tạo .env ở gốc repo từ .env.example khi chưa có, để repo vừa clone chạy được `pnpm dev`.
// Không bao giờ ghi đè .env đã có.
// Sau đó sinh khóa ký license Ed25519 cho dev ở LICENSE_PRIVATE_KEY_PATH nếu file chưa có (api
// không khởi động khi thiếu khóa). Không bao giờ ghi đè khóa đã có.
import { generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, '.env');
const example = resolve(root, '.env.example');
// api chạy trong apps/api khi dev: đường dẫn tương đối của biến tính từ đây (như UPLOAD_DIR).
const apiDir = resolve(root, 'apps/api');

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

/** LICENSE_PRIVATE_KEY_PATH: môi trường trước (như api), rồi .env. Rỗng coi như không đặt. */
function licenseKeyPath() {
  const fromProcess = process.env.LICENSE_PRIVATE_KEY_PATH?.trim();
  if (fromProcess) {
    return fromProcess;
  }
  if (!existsSync(target)) {
    return undefined;
  }
  return parseEnv(readFileSync(target, 'utf8')).LICENSE_PRIVATE_KEY_PATH?.trim() || undefined;
}

/**
 * Giá trị trông như nội dung khóa (dán cả PEM vào biến đường dẫn): có xuống dòng hoặc `-----BEGIN`.
 * Cùng quy tắc với `looksLikeKeyContent` của apps/api/src/config/env.ts (script chạy trước khi build
 * nên không import được mã TS).
 */
function looksLikeKeyContent(value) {
  return /[\r\n]/.test(value) || value.includes('-----BEGIN');
}

const keyPath = licenseKeyPath();
if (keyPath && looksLikeKeyContent(keyPath)) {
  // Không dùng làm đường dẫn, không in lại giá trị; api sẽ dừng và nêu biến này.
  console.log(
    'Bỏ qua sinh khóa ký license cho dev: LICENSE_PRIVATE_KEY_PATH phải là đường dẫn file khóa, không phải nội dung khóa.',
  );
} else if (keyPath) {
  const keyFile = resolve(apiDir, keyPath);
  if (!existsSync(keyFile)) {
    const { privateKey } = generateKeyPairSync('ed25519');
    try {
      mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
      writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), {
        mode: 0o600,
        flag: 'wx',
      });
      chmodSync(keyFile, 0o600);
      console.log(`Đã tạo khóa ký license cho dev ở ${relative(root, keyFile)}`);
    } catch (err) {
      // EEXIST: tiến trình khác vừa tạo khóa, giữ nguyên.
      if (err?.code !== 'EEXIST') {
        throw err;
      }
    }
  }
}
