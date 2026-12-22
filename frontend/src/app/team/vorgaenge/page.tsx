'use client';

import { StaffOrders } from '@/components/orders/order-list';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { t } = useI18n();
  return (
    <>
      <h1 className="mb-6 text-3xl font-bold">{t('Vorgänge', 'Orders')}</h1>
      <StaffOrders />
    </>
  );
}
