import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetAppState } from './test-utils';

// Không mở kết nối Socket.IO thật trong test: chuông thông báo (trong `AdminLayout`) dùng socket giả,
// test điều khiển phía server qua `latestSocket()` của `test-utils`.
vi.mock('socket.io-client', async () => {
  const { fakeIo } = await import('./fake-socket');
  return { io: fakeIo };
});

// Chuyển trang của React Router chạy trong `startTransition`, React chia nhỏ lần render. Khi máy
// bận (nhiều test chạy song song), render cả khung antd có thể quá 1 giây mặc định của `findBy*`
// / `waitFor`. Nâng lên 5 giây để test không chập chờn; phần tử không bao giờ xuất hiện vẫn làm
// test đỏ.
configure({ asyncUtilTimeout: 5000 });

// jsdom chưa có `matchMedia`, antd (Grid, responsive) cần nó.
if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

// jsdom chưa có `ResizeObserver`, Dropdown / Tooltip của antd cần nó.
if (!('ResizeObserver' in window)) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: ResizeObserverStub });
}

beforeEach(() => {
  resetAppState();
});

afterEach(() => {
  cleanup();
  resetAppState();
});
