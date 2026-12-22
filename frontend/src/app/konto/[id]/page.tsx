'use client';

import { useParams } from 'next/navigation';
import { DesignDetail } from '@/components/design-detail';
import { Guard } from '@/components/guard';
import { PageShell } from '@/components/shell';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <PageShell>
      <Guard roles={['customer']}>{(u) => <DesignDetail id={id} user={u} />}</Guard>
    </PageShell>
  );
}
