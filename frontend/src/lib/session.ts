'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Role, User } from './types';

export const DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export function useUser() {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<User | null>('/auth/me'), staleTime: 60_000 });
  return { user: q.data ?? null, loading: q.isPending, error: q.error };
}

export function useSignedIn() {
  const qc = useQueryClient();
  return (u: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'config' });
    qc.setQueryData(['me'], u);
  };
}

export const homeOf = (role: Role) => (role === 'customer' ? '/konto' : '/team');
