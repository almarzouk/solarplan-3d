'use client';

import { useI18n } from '@/lib/i18n';
import { PageShell } from './shell';
import { LinkButton } from './ui';

export function NotFound() {
  const { t } = useI18n();
  return (
    <PageShell>
      <div className="grid items-center gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <h1 className="text-5xl font-extrabold text-balance sm:text-7xl">{t('Diese Seite gibt es nicht.', 'This page does not exist.')}</h1>
          <p className="mt-5 mb-8 text-lg text-muted sm:text-xl">{t('Vielleicht ist der Link veraltet oder vertippt.', 'The link may be outdated or mistyped.')}</p>
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/">{t('Zur Startseite', 'To the home page')}</LinkButton>
            <LinkButton href="/planer" variant="secondary">
              {t('Dach planen', 'Plan your roof')}
            </LinkButton>
          </div>
        </div>
        <picture>
          <img src="/bilder/abend-breit.webp" width={1216} height={640} alt="" className="h-auto w-full rounded-3xl" />
        </picture>
      </div>
    </PageShell>
  );
}
