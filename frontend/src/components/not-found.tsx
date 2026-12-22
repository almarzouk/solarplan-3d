'use client';

import { useI18n } from '@/lib/i18n';
import { PageShell } from './shell';
import { LinkButton } from './ui';

export function NotFound() {
  const { t } = useI18n();
  return (
    <PageShell narrow>
      <h1 className="mb-3 text-4xl font-bold">{t('Diese Seite gibt es nicht.', 'This page does not exist.')}</h1>
      <p className="mb-6 text-muted">{t('Vielleicht ist der Link veraltet oder vertippt.', 'The link may be outdated or mistyped.')}</p>
      <LinkButton href="/">{t('Zur Startseite', 'To the home page')}</LinkButton>
    </PageShell>
  );
}
