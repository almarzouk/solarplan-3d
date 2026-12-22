'use client';

import { useParams } from 'next/navigation';
import { DesignDetail } from '@/components/design-detail';
import { useUser } from '@/lib/session';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { user } = useUser();
  return user && <DesignDetail id={id} user={user} />;
}
