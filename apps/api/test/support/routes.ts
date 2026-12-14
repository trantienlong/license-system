import type { NestExpressApplication } from '@nestjs/platform-express';

/** Một route HTTP đã đăng ký: method chữ hoa, path mẫu của Express (`/api/admin/orders/:id`). */
export interface RegisteredRoute {
  method: string;
  path: string;
}

interface RouterLayer {
  route?: { path: unknown; methods: Record<string, boolean> };
}

/** Route thử của e2e (`ProbeModule`), không có trong app thật. */
const PROBE_PREFIX = '/api/test-probe';

/**
 * Route của controller: dưới `/api/`, không có ký tự đại diện. Middleware gắn bằng
 * `MiddlewareConsumer` (pino-http, body parser) cũng là route của Express (`app.all('/api{/*splat}')`
 * đăng ký mọi method) nên bị loại ở đây.
 */
function isControllerPath(path: string): boolean {
  return path.startsWith('/api/') && !/[{}*]/.test(path) && !path.startsWith(PROBE_PREFIX);
}

/**
 * Mọi route HTTP của app đã dựng, lấy từ router của Express (Story 7.2): mỗi cặp method + path một
 * phần tử, sắp theo path rồi method. Bỏ route thử `/api/test-probe/*`, route của middleware và
 * method `_all`.
 */
export function listRoutes(app: NestExpressApplication): RegisteredRoute[] {
  const instance = app.getHttpAdapter().getInstance() as { router: { stack: RouterLayer[] } };
  const routes: RegisteredRoute[] = [];
  for (const layer of instance.router.stack) {
    const route = layer.route;
    if (!route || typeof route.path !== 'string' || !isControllerPath(route.path)) {
      continue;
    }
    for (const [method, enabled] of Object.entries(route.methods)) {
      if (enabled && method !== '_all') {
        routes.push({ method: method.toUpperCase(), path: route.path });
      }
    }
  }
  const unique = new Map(routes.map((route) => [routeKey(route), route]));
  return [...unique.values()].sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  );
}

/** `METHOD path`, dùng làm khóa và trong thông báo lỗi. */
export function routeKey(route: RegisteredRoute): string {
  return `${route.method} ${route.path}`;
}

function segments(path: string): string[] {
  return path.split('?')[0]!.split('/').filter(Boolean);
}

/**
 * Route đã đăng ký mà một path cụ thể hoặc path mẫu (`/api/admin/orders/:orderA/confirm?x=1`) trỏ
 * tới: khớp từng đoạn (bỏ query string), đoạn `:x` của route khớp mọi đoạn, đoạn `:x` của `path`
 * chỉ khớp đoạn `:x` của route. Nhiều route khớp thì chọn route có nhiều đoạn tĩnh nhất (như
 * `/customers/trial-days` thắng `/customers/:id`). Không khớp route nào: undefined.
 */
export function matchRoute(
  method: string,
  path: string,
  routes: readonly RegisteredRoute[],
): RegisteredRoute | undefined {
  const wanted = segments(path);
  let best: { route: RegisteredRoute; staticCount: number } | undefined;
  for (const route of routes) {
    if (route.method !== method.toUpperCase()) {
      continue;
    }
    const parts = segments(route.path);
    if (parts.length !== wanted.length) {
      continue;
    }
    let staticCount = 0;
    const matches = parts.every((part, index) => {
      const segment = wanted[index]!;
      if (part.startsWith(':')) {
        return true;
      }
      staticCount += 1;
      return !segment.startsWith(':') && part === segment;
    });
    if (matches && (!best || staticCount > best.staticCount)) {
      best = { route, staticCount };
    }
  }
  return best?.route;
}

/** Thay mỗi tham số `:x` của path mẫu bằng `value` (ví dụ id sai dạng). */
export function fillParams(path: string, value: string): string {
  return path
    .split('/')
    .map((part) => (part.startsWith(':') ? encodeURIComponent(value) : part))
    .join('/');
}
