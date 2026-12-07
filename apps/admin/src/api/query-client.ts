import { QueryClient } from '@tanstack/react-query';

/** Một `QueryClient` cho cả app. `http.ts` xóa cache này khi phiên kết thúc. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
