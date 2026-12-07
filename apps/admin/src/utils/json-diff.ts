export type JsonDiffKind = 'added' | 'removed' | 'changed';

/** Một trường khác nhau giữa trước và sau. `before` / `after` vắng mặt khi trường bị thêm / bỏ. */
export interface JsonDiffEntry {
  /** Đường dẫn nối bằng dấu chấm (`smtp.host`). Rỗng khi cả giá trị gốc không phải object. */
  path: string;
  kind: JsonDiffKind;
  before?: unknown;
  after?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Làm phẳng JSON thành `đường dẫn → lá`. Object đi sâu theo từng khóa; mảng, giá trị đơn và object
 * rỗng lồng bên trong là lá. Gốc null / undefined thì không có lá; gốc không phải object là một lá
 * ở đường dẫn rỗng.
 */
export function flattenJson(value: unknown): Map<string, unknown> {
  const leaves = new Map<string, unknown>();
  const walk = (node: unknown, path: string, isRoot: boolean): void => {
    if (isPlainObject(node) && (isRoot || Object.keys(node).length > 0)) {
      for (const [key, child] of Object.entries(node)) {
        walk(child, path === '' ? key : `${path}.${key}`, false);
      }
      return;
    }
    leaves.set(path, node);
  };
  if (value !== null && value !== undefined) {
    walk(value, '', true);
  }
  return leaves;
}

/** So sánh sâu hai giá trị JSON (thứ tự khóa không quan trọng, thứ tự phần tử mảng có). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => jsonEqual(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]))
    );
  }
  return false;
}

/**
 * Các trường thêm, bỏ hoặc đổi giữa `before` và `after` (đã làm phẳng). Trường giữ nguyên không có
 * trong kết quả. Thứ tự: trường của `before` (bỏ / đổi) rồi trường chỉ có ở `after` (thêm).
 */
export function diffJson(before: unknown, after: unknown): JsonDiffEntry[] {
  const beforeLeaves = flattenJson(before);
  const afterLeaves = flattenJson(after);
  const entries: JsonDiffEntry[] = [];
  for (const [path, value] of beforeLeaves) {
    if (!afterLeaves.has(path)) {
      entries.push({ path, kind: 'removed', before: value });
    } else if (!jsonEqual(value, afterLeaves.get(path))) {
      entries.push({ path, kind: 'changed', before: value, after: afterLeaves.get(path) });
    }
  }
  for (const [path, value] of afterLeaves) {
    if (!beforeLeaves.has(path)) {
      entries.push({ path, kind: 'added', after: value });
    }
  }
  return entries;
}
