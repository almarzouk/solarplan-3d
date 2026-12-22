'use client';

import { StaffDesigns } from '@/components/design-list';
import { PageHead } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t('Entwürfe', 'Designs')} />
      <StaffDesigns />
    </>
  );
}
