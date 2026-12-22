'use client';

import { DesignList } from '@/components/design-list';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { t } = useI18n();
  return (
    <>
      <h1 className="mb-6 text-3xl font-bold">{t('Entwürfe', 'Designs')}</h1>
      <DesignList base="/team/entwuerfe" staff />
    </>
  );
}
