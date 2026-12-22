'use client';

import Link from 'next/link';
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
      <Link href="/konto" className="mb-3 inline-block text-sm font-semibold text-petrol-700 hover:underline">
        ← {t('Mein Konto', 'My account')}
      </Link>
      <Guard roles={['customer']}>{(u) => <OrderDetail id={id} user={u} />}</Guard>
    </PageShell>
  );
}
