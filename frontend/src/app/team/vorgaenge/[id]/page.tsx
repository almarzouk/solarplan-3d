'use client';

import { useParams } from 'next/navigation';
import { Guard } from '@/components/guard';
import { OrderDetail } from '@/components/orders/order-detail';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <Guard roles={['planner', 'admin']}>{(u) => <OrderDetail id={id} user={u} />}</Guard>;
}
