/** Khoảng trắng không ngắt dòng, để số tiền và ký hiệu `₫` luôn nằm cùng một dòng. */
const NBSP = ' ';

/**
 * Định dạng số tiền VND (số nguyên, AGENTS.md quy tắc 6): `1250000` → `1.250.000 ₫`.
 * Tự nhóm nghìn bằng dấu chấm, không dùng `Intl`, để kết quả không phụ thuộc dữ liệu ICU.
 * Dấu cách trước `₫` là NBSP.
 *
 * @throws {RangeError} khi `amount` không phải số nguyên an toàn (số lẻ, `NaN`, `Infinity`, quá lớn).
 */
export function formatVnd(amount: number): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`Số tiền phải là số nguyên an toàn, nhận ${String(amount)}`);
  }
  const digits = String(Math.abs(amount));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${amount < 0 ? '-' : ''}${grouped}${NBSP}₫`;
}

const DIGIT_WORDS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
/** Đơn vị của từng nhóm 3 chữ số, từ phải sang. `Number.MAX_SAFE_INTEGER` có 6 nhóm. */
const GROUP_UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

/**
 * Đọc một nhóm 3 chữ số (1–999). `full`: đọc đủ hàng trăm, kể cả "không trăm" (mọi nhóm sau nhóm
 * cao nhất); nhóm cao nhất thì bỏ số 0 đứng đầu.
 */
function readGroup(group: number, full: boolean): string[] {
  const hundreds = Math.floor(group / 100);
  const tens = Math.floor(group / 10) % 10;
  const units = group % 10;
  const words: string[] = [];
  const readHundreds = full || hundreds > 0;
  if (readHundreds) {
    words.push(DIGIT_WORDS[hundreds], 'trăm');
  }
  if (tens === 0) {
    if (units > 0) {
      if (readHundreds) {
        words.push('lẻ');
      }
      words.push(DIGIT_WORDS[units]);
    }
  } else if (tens === 1) {
    words.push('mười');
    if (units === 5) {
      words.push('lăm');
    } else if (units > 0) {
      words.push(DIGIT_WORDS[units]);
    }
  } else {
    words.push(DIGIT_WORDS[tens], 'mươi');
    if (units === 1) {
      words.push('mốt');
    } else if (units === 4) {
      words.push('tư');
    } else if (units === 5) {
      words.push('lăm');
    } else if (units > 0) {
      words.push(DIGIT_WORDS[units]);
    }
  }
  return words;
}

/**
 * Số tiền VND bằng chữ cho phiếu thu (architecture 6.6): `450000` → `Bốn trăm năm mươi nghìn đồng`.
 * Chia nhóm 3 chữ số từ phải sang, bỏ nhóm bằng 0; mọi nhóm sau nhóm cao nhất đọc đủ hàng trăm
 * (`1000005` → `Một triệu không trăm lẻ năm đồng`). Dùng "lẻ" (không "linh"), "nghìn" (không
 * "ngàn"), "mốt" / "tư" / "lăm" ở hàng đơn vị sau "mươi". Viết hoa chữ đầu, kết thúc bằng "đồng".
 *
 * @throws {RangeError} khi `amount` âm hoặc không phải số nguyên an toàn (như `formatVnd`).
 */
export function toVietnameseWords(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError(`Số tiền phải là số nguyên an toàn không âm, nhận ${String(amount)}`);
  }
  if (amount === 0) {
    return 'Không đồng';
  }
  const groups: number[] = [];
  for (let rest = amount; rest > 0; rest = Math.floor(rest / 1000)) {
    groups.push(rest % 1000);
  }
  const top = groups.length - 1;
  const words: string[] = [];
  for (let i = top; i >= 0; i -= 1) {
    if (groups[i] === 0) {
      continue;
    }
    words.push(...readGroup(groups[i], i !== top));
    if (GROUP_UNITS[i] !== '') {
      words.push(GROUP_UNITS[i]);
    }
  }
  const text = words.join(' ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} đồng`;
}
