import type { DestinationStream } from 'pino';

export type LogLine = Record<string, unknown> & { level: number; msg?: string; requestId?: string };

/** Stream thu log của pino: mỗi lần write là một dòng JSON kết thúc bằng '\n'. */
export class CaptureStream implements DestinationStream {
  private readonly chunks: string[] = [];

  write(chunk: string): void {
    this.chunks.push(chunk);
  }

  /** Mọi dòng log thô (không rỗng). */
  rawLines(): string[] {
    return this.chunks
      .join('')
      .split('\n')
      .filter((line) => line.length > 0);
  }

  /** Parse từng dòng bằng JSON.parse: ném lỗi nếu có dòng không phải JSON. */
  lines(): LogLine[] {
    return this.rawLines().map((line) => JSON.parse(line) as LogLine);
  }
}

/**
 * pino-http ghi dòng log request khi phản hồi 'finish', có thể sau khi supertest đã nhận xong.
 * Chờ tới khi có dòng thỏa điều kiện.
 */
export async function waitForLine(
  stream: CaptureStream,
  predicate: (line: LogLine) => boolean,
): Promise<LogLine> {
  for (let i = 0; i < 100; i++) {
    const found = stream.lines().find(predicate);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Không thấy dòng log mong đợi');
}
