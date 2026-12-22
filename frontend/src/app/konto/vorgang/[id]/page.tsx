'use client';

import { useParams } from 'next/navigation';
import { Guard } from '@/components/guard';
import { OrderDetail } from '@/components/orders/order-detail';
import { PageShell } from '@/components/shell';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  return (
    <PageShell>
      <Guard roles={['customer']}>{(u) => <OrderDetail id={id} user={u} back={['/konto', t('Mein Konto', 'My account')]} />}</Guard>
    </PageShell>
  );
}
