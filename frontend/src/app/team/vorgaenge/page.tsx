'use client';

import { Suspense } from 'react';
import { StaffOrders } from '@/components/orders/order-list';
import { PageHead } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t('Vorgänge', 'Orders')} />
      <Suspense>
        <StaffOrders />
      </Suspense>
    </>
  );
}
