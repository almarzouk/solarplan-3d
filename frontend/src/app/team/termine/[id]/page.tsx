'use client';

import { useParams } from 'next/navigation';
import { Guard } from '@/components/guard';
import { JobDetail } from '@/components/orders/job';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <Guard roles={['installer']}>{(u) => <JobDetail id={id} user={u} />}</Guard>;
}
