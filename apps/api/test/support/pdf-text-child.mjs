// Tiến trình Node riêng của `readPdf` (pdf-text.ts): đọc PDF từ stdin bằng `pdf-parse`, in JSON
// `{ text, pages }` ra stdout. Không chạy trong Jest: pdfjs (bên trong `pdf-parse`) nạp fake worker
// bằng `import()` động, sandbox vm của Jest không chạy được nếu thiếu `--experimental-vm-modules`.
import { PDFParse } from 'pdf-parse';

const chunks = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk);
}

const parser = new PDFParse({ data: Buffer.concat(chunks) });
try {
  const { text } = await parser.getText();
  const { total } = await parser.getInfo();
  process.stdout.write(JSON.stringify({ text, pages: total }));
} finally {
  await parser.destroy();
}
