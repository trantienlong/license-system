import { createServer } from 'node:http';
import { AdminIoAdapter } from './admin-io.adapter';

describe('AdminIoAdapter', () => {
  it('allows only ADMIN_ORIGIN with credentials, overriding the gateway options', async () => {
    const http = createServer();
    const adapter = new AdminIoAdapter(http, 'http://localhost:5173');

    const server = adapter.createIOServer(0, {
      path: '/ws',
      serveClient: false,
      cors: { origin: '*' },
    });
    try {
      // Server attached to the app's HTTP server (port 0), with the gateway's path kept.
      expect(server.httpServer).toBe(http);
      expect(server.path()).toBe('/ws');
      const opts = (server as unknown as { opts: { cors: unknown; serveClient: boolean } }).opts;
      expect(opts.cors).toEqual({ origin: ['http://localhost:5173'], credentials: true });
      expect(opts.serveClient).toBe(false);
    } finally {
      await new Promise<void>((resolve) => {
        void server.close(() => resolve());
      });
    }
  });
});
