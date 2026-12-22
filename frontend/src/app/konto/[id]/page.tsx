'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { DesignDetail } from '@/components/design-detail';
import { Guard } from '@/components/guard';
import { PageShell } from '@/components/shell';
import { useI18n } from '@/lib/i18n';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  return (
    <PageShell>
      <Link href="/konto" className="no-print mb-3 inline-block text-sm font-semibold text-petrol-700 hover:underline">
        ← {t('Meine Entwürfe', 'My designs')}
      </Link>
      <Guard roles={['customer']}>{(u) => <DesignDetail id={id} user={u} />}</Guard>
    </PageShell>
  );
}
