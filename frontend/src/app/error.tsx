'use client';

import { PageShell } from '@/components/shell';
import { ErrorNotice } from '@/components/ui';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <PageShell narrow>
      <ErrorNotice error={error} retry={reset} />
    </PageShell>
  );
}
