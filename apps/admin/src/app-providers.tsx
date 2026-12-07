import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import type { ReactNode } from 'react';
import { queryClient } from './api/query-client';
import './utils/vn-time';

export interface AppProvidersProps {
  children: ReactNode;
}

/** Provider dùng chung: TanStack Query, antd tiếng Việt (`vi_VN`), dayjs giờ VN. */
export function AppProviders({ children }: AppProvidersProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider locale={viVN}>
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
