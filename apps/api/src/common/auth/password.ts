import { randomInt } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';

/** Tham số Argon2id theo architecture mục 11: 19 MiB, 2 vòng, 1 luồng. */
export const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Bảng chữ của mật khẩu tạm: bỏ các ký tự dễ nhầm (I, O, l, o, 0, 1). */
export const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const TEMP_PASSWORD_LENGTH = 12;

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

/** Trả false (không ném lỗi) khi mật khẩu sai hoặc chuỗi hash hỏng. */
export async function verifyPassword(passwordHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

/** Mật khẩu tạm 12 ký tự, sinh bằng crypto.randomInt (không dùng Math.random). */
export function generateTempPassword(): string {
  let result = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
    result += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return result;
}
