import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * `client-sdk/PROTOCOL.md` phải chép nguyên văn mục 7.2 và mục 8 của
 * `docs/planning/architecture.md` (TCCN 14, AGENTS.md quy tắc 8). Sửa architecture mà không chép
 * lại (hoặc sửa PROTOCOL.md trực tiếp) thì test này đỏ.
 */

const ARCHITECTURE = readFileSync(
  new URL('../../../docs/planning/architecture.md', import.meta.url),
  'utf8',
);
const PROTOCOL = readFileSync(new URL('../../PROTOCOL.md', import.meta.url), 'utf8');

/** Đoạn từ dòng tiêu đề khớp `start` tới trước dòng tiêu đề khớp `end`. */
function sliceSection(text: string, start: RegExp, end: RegExp): string {
  const from = text.search(start);
  if (from < 0) {
    throw new Error(`Không thấy tiêu đề ${start}`);
  }
  const rest = text.slice(from);
  const to = rest.search(end);
  if (to < 0) {
    throw new Error(`Không thấy tiêu đề ${end}`);
  }
  return rest.slice(0, to).trim();
}

/** Nội dung giữa `<!-- BEGIN architecture.md {name} -->` và `<!-- END … -->` (đúng một khối). */
function block(text: string, name: string): string {
  const begin = `<!-- BEGIN architecture.md ${name} -->`;
  const end = `<!-- END architecture.md ${name} -->`;
  expect(text.split(begin)).toHaveLength(2);
  expect(text.split(end)).toHaveLength(2);
  const from = text.indexOf(begin) + begin.length;
  const to = text.indexOf(end);
  expect(to).toBeGreaterThan(from);
  return text.slice(from, to).trim();
}

describe('PROTOCOL.md đồng bộ với architecture.md (TCCN 14)', () => {
  it('khối 7.2 bằng nguyên văn mục 7.2 (từ "### 7.2" tới trước "### 7.3")', () => {
    const section = sliceSection(ARCHITECTURE, /^### 7\.2 /m, /^### 7\.3 /m);
    expect(section.startsWith('### 7.2 Client API')).toBe(true);
    expect(block(PROTOCOL, '7.2')).toBe(section);
  });

  it('khối 8 bằng nguyên văn mục 8 (từ "## 8." tới trước "## 9.")', () => {
    const section = sliceSection(ARCHITECTURE, /^## 8\. /m, /^## 9\. /m);
    for (const heading of ['### 8.1 ', '### 8.2 ', '### 8.3 ', '### 8.4 ', '### 8.5 ']) {
      expect(section).toContain(heading);
    }
    expect(block(PROTOCOL, '8')).toBe(section);
  });

  it('so sánh nhạy với từng ký tự', () => {
    const section = sliceSection(ARCHITECTURE, /^## 8\. /m, /^## 9\. /m);
    const changed = section.replace('offlineValidUntil', 'offlineValidUntiI');
    expect(changed).not.toBe(section);
    expect(block(PROTOCOL, '8')).not.toBe(changed);
  });
});
