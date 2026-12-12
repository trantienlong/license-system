import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

/** Chữ và số trang trích từ một file PDF. */
export interface PdfText {
  /** Chữ của mọi trang, đã gộp mọi khoảng trắng liên tiếp (kể cả NBSP, xuống dòng) thành một dấu cách. */
  text: string;
  pages: number;
}

const CHILD = join(__dirname, 'pdf-text-child.mjs');

/**
 * Trích chữ từ PDF bằng `pdf-parse` (devDependency chỉ dùng trong test) chạy ở một tiến trình Node
 * riêng (`pdf-text-child.mjs`): pdfjs bên trong nạp worker bằng `import()` động, Jest không chạy
 * được. So chuỗi trên `text` bằng dấu cách thường, ví dụ `450.000 ₫`.
 */
export function readPdf(pdf: Buffer): PdfText {
  const out = execFileSync(process.execPath, [CHILD], { input: pdf, maxBuffer: 16 * 1024 * 1024 });
  const { text, pages } = JSON.parse(out.toString('utf8')) as PdfText;
  return { text: text.replace(/\s+/g, ' ').trim(), pages };
}

/**
 * Parser của supertest gom byte của phản hồi thành `Buffer`: `.buffer(true).parse(pdfBody)`, rồi đọc
 * `res.body as Buffer`. Ở Node, superagent truyền vào stream của phản hồi (`IncomingMessage`).
 */
export function pdfBody(res: unknown, callback: (err: Error | null, body: Buffer) => void): void {
  const stream = res as Readable;
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  stream.on('end', () => callback(null, Buffer.concat(chunks)));
  stream.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}
