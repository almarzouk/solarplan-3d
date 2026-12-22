'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { I18nProvider, type Locale } from '@/lib/i18n';

export function Providers({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status > 0 && e.status < 500) } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <I18nProvider initial={locale}>{children}</I18nProvider>
    </QueryClientProvider>
  );
}
