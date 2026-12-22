'use client';

import { useParams } from 'next/navigation';
import { Guard } from '@/components/guard';
import { OrderDetail } from '@/components/orders/order-detail';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  return <Guard roles={['planner', 'admin']}>{(u) => <OrderDetail id={id} user={u} back={['/team/vorgaenge', t('Vorgänge', 'Orders')]} />}</Guard>;
}
