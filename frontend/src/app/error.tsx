'use client';

import { PageShell } from '@/components/shell';
import { ErrorNotice } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  const { t } = useI18n();
  return (
    <PageShell narrow>
      <h1 className="mb-6 text-4xl font-extrabold sm:text-5xl">{t('Das hat nicht geklappt.', 'That did not work.')}</h1>
      <ErrorNotice error={error} retry={reset} />
    </PageShell>
  );
}
