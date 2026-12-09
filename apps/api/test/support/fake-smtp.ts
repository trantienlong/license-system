import { type AddressInfo, type Server, type Socket, createServer } from 'node:net';

/** Tùy chọn của máy chủ SMTP giả. Đổi được giữa các test bằng `configure`. */
export interface FakeSmtpOptions {
  /** Từ chối mọi lần AUTH bằng 535. */
  rejectAuth?: boolean;
  /** Chờ bấy nhiêu ms rồi mới gửi lời chào 220. */
  greetingDelayMs?: number;
}

/** Thông tin đăng nhập nhận được qua `AUTH PLAIN`. */
export interface ReceivedAuth {
  username: string;
  password: string;
}

/** Một email đã nhận xong (sau DATA). */
export interface ReceivedMessage {
  /** Địa chỉ của `MAIL FROM`. */
  from: string;
  /** Địa chỉ của các lệnh `RCPT TO`. */
  to: string[];
  /** AUTH đã thành công trên kết nối này, null nếu không đăng nhập. */
  auth: ReceivedAuth | null;
  /** Dữ liệu thô của DATA (header + thân, CRLF, đã bỏ dot-stuffing). */
  raw: string;
}

const HOST = '127.0.0.1';
const DEFAULT_WAIT_MS = 5000;

interface Session {
  auth: ReceivedAuth | null;
  from: string | null;
  to: string[];
  /** Đang nhận dữ liệu của DATA. */
  data: string[] | null;
  /** Đang chờ dòng base64 của `AUTH PLAIN` (không kèm initial response). */
  awaitingAuth: boolean;
}

function newSession(): Session {
  return { auth: null, from: null, to: [], data: null, awaitingAuth: false };
}

/** `<a@b>` trong `MAIL FROM:<a@b> SIZE=…` → `a@b`. */
function addressOf(argument: string): string {
  const match = /<([^>]*)>/.exec(argument);
  return match?.[1] ?? argument.trim();
}

function decodePlain(base64: string): ReceivedAuth {
  const [, username = '', password = ''] = Buffer.from(base64, 'base64')
    .toString('utf8')
    .split('\0');
  return { username, password };
}

/**
 * Máy chủ SMTP giả cho e2e (`node:net`, không thư viện ngoài): EHLO / HELO, `AUTH PLAIN`, MAIL,
 * RCPT, DATA, RSET, NOOP, QUIT. Không có STARTTLS nên nodemailer gửi trên kết nối thường. Ghi lại
 * mọi email nhận được và mọi lần AUTH.
 */
export class FakeSmtpServer {
  readonly messages: ReceivedMessage[] = [];
  readonly authAttempts: ReceivedAuth[] = [];
  private readonly sockets = new Set<Socket>();
  private readonly listeners = new Set<() => void>();
  private options: FakeSmtpOptions;

  private constructor(
    private readonly server: Server,
    options: FakeSmtpOptions,
  ) {
    this.options = { ...options };
    server.on('connection', (socket) => this.accept(socket));
  }

  /** Mở máy chủ trên `127.0.0.1`, cổng ngẫu nhiên. */
  static async start(options: FakeSmtpOptions = {}): Promise<FakeSmtpServer> {
    const server = createServer();
    const fake = new FakeSmtpServer(server, options);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, HOST, () => {
        server.off('error', reject);
        resolve();
      });
    });
    return fake;
  }

  get host(): string {
    return HOST;
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  /** Thay tùy chọn cho các kết nối mới. */
  configure(options: FakeSmtpOptions): void {
    this.options = { ...options };
  }

  /** Xóa email và AUTH đã ghi, đưa tùy chọn về mặc định. */
  reset(): void {
    this.messages.length = 0;
    this.authAttempts.length = 0;
    this.options = {};
  }

  /** Chờ tới khi đã nhận ít nhất `count` email (quá `timeoutMs` thì ném lỗi). */
  async waitForMessages(count: number, timeoutMs = DEFAULT_WAIT_MS): Promise<ReceivedMessage[]> {
    if (this.messages.length >= count) {
      return this.messages.slice();
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(check);
        reject(new Error(`Máy chủ SMTP giả mới nhận ${this.messages.length}/${count} email`));
      }, timeoutMs);
      const check = () => {
        if (this.messages.length >= count) {
          clearTimeout(timer);
          this.listeners.delete(check);
          resolve();
        }
      };
      this.listeners.add(check);
    });
    return this.messages.slice();
  }

  /** Đóng mọi kết nối và máy chủ. */
  async close(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: Socket): void {
    this.sockets.add(socket);
    socket.setEncoding('utf8');
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => socket.destroy());

    const session = newSession();
    const { greetingDelayMs = 0, rejectAuth = false } = this.options;
    const send = (line: string) => {
      if (!socket.destroyed) {
        socket.write(`${line}\r\n`);
      }
    };

    let buffer = '';
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf('\r\n');
      while (end !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        this.handleLine(session, line, send, rejectAuth, socket);
        end = buffer.indexOf('\r\n');
      }
    });

    const greet = () => send('220 fake.smtp ESMTP');
    if (greetingDelayMs > 0) {
      const timer = setTimeout(greet, greetingDelayMs);
      socket.on('close', () => clearTimeout(timer));
    } else {
      greet();
    }
  }

  private handleLine(
    session: Session,
    line: string,
    send: (line: string) => void,
    rejectAuth: boolean,
    socket: Socket,
  ): void {
    if (session.data) {
      if (line === '.') {
        this.messages.push({
          from: session.from ?? '',
          to: session.to.slice(),
          auth: session.auth,
          raw: session.data.join('\r\n'),
        });
        session.data = null;
        session.from = null;
        session.to = [];
        send('250 2.0.0 OK queued');
        for (const listener of [...this.listeners]) {
          listener();
        }
      } else {
        // Bỏ dot-stuffing: dòng bắt đầu bằng ".." là dòng bắt đầu bằng ".".
        session.data.push(line.startsWith('.') ? line.slice(1) : line);
      }
      return;
    }
    if (session.awaitingAuth) {
      session.awaitingAuth = false;
      this.authenticate(session, decodePlain(line), send, rejectAuth);
      return;
    }

    const space = line.indexOf(' ');
    const verb = (space === -1 ? line : line.slice(0, space)).toUpperCase();
    const argument = space === -1 ? '' : line.slice(space + 1);
    switch (verb) {
      case 'EHLO':
        send('250-fake.smtp');
        send('250 AUTH PLAIN');
        return;
      case 'HELO':
        send('250 fake.smtp');
        return;
      case 'AUTH': {
        const [method = '', initial] = argument.split(' ');
        if (method.toUpperCase() !== 'PLAIN') {
          send('504 5.5.4 Unrecognized authentication type');
          return;
        }
        if (initial === undefined || initial === '=') {
          session.awaitingAuth = true;
          send('334 ');
          return;
        }
        this.authenticate(session, decodePlain(initial), send, rejectAuth);
        return;
      }
      case 'MAIL':
        session.from = addressOf(argument);
        session.to = [];
        send('250 2.1.0 OK');
        return;
      case 'RCPT':
        session.to.push(addressOf(argument));
        send('250 2.1.5 OK');
        return;
      case 'DATA':
        session.data = [];
        send('354 End data with <CR><LF>.<CR><LF>');
        return;
      case 'RSET':
        session.from = null;
        session.to = [];
        send('250 2.0.0 OK');
        return;
      case 'NOOP':
        send('250 2.0.0 OK');
        return;
      case 'QUIT':
        send('221 2.0.0 Bye');
        socket.end();
        return;
      default:
        send('502 5.5.2 Command not implemented');
    }
  }

  private authenticate(
    session: Session,
    auth: ReceivedAuth,
    send: (line: string) => void,
    rejectAuth: boolean,
  ): void {
    this.authAttempts.push(auth);
    if (rejectAuth) {
      send('535 5.7.8 Authentication credentials invalid');
      return;
    }
    session.auth = auth;
    send('235 2.7.0 Authentication successful');
  }
}

/** Tách phần header và thân của email thô. */
function splitMessage(raw: string): { headers: string; body: string } {
  const index = raw.indexOf('\r\n\r\n');
  return index === -1
    ? { headers: raw, body: '' }
    : { headers: raw.slice(0, index), body: raw.slice(index + 4) };
}

/** Giá trị header `name` (không phân biệt hoa thường, đã nối các dòng gập), hoặc undefined. */
export function messageHeader(raw: string, name: string): string | undefined {
  const unfolded = splitMessage(raw).headers.replace(/\r\n[ \t]+/g, ' ');
  const prefix = `${name.toLowerCase()}:`;
  const line = unfolded.split('\r\n').find((item) => item.toLowerCase().startsWith(prefix));
  return line?.slice(prefix.length).trim();
}

function decodeQuotedPrintable(text: string): string {
  const bytes: number[] = [];
  const input = text.replace(/=\r\n/g, '');
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!;
    if (char === '=' && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(char, 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Giải mã encoded-word RFC 2047 (`=?UTF-8?B?…?=`, `=?UTF-8?Q?…?=`) trong một header. */
export function decodeMimeWords(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _charset: string, kind: string, text) => {
      const encoded = String(text);
      return kind.toUpperCase() === 'B'
        ? Buffer.from(encoded, 'base64').toString('utf8')
        : decodeQuotedPrintable(encoded.replace(/_/g, ' '));
    });
}

/** Tiêu đề email đã giải mã. */
export function messageSubject(raw: string): string {
  return decodeMimeWords(messageHeader(raw, 'Subject') ?? '');
}

/**
 * Thân text của email đã giải mã theo `Content-Transfer-Encoding` (quoted-printable, base64, hoặc
 * 7bit / 8bit để nguyên). Dòng mới đổi về `\n`.
 */
export function messageText(raw: string): string {
  const { body } = splitMessage(raw);
  const encoding = (messageHeader(raw, 'Content-Transfer-Encoding') ?? '7bit').toLowerCase();
  let text: string;
  if (encoding === 'base64') {
    text = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  } else if (encoding === 'quoted-printable') {
    text = decodeQuotedPrintable(body);
  } else {
    text = body;
  }
  return text.replace(/\r\n/g, '\n');
}
