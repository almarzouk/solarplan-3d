'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { emptyDesign, useDesigner } from './store';
import type { Role, User } from './types';

export const DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export function useUser() {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<User | null>('/auth/me'), staleTime: 60_000 });
  return { user: q.data ?? null, loading: q.isPending, error: q.error };
}

/** The next person at this browser must not find an unfinished design or protocol. */
function forgetDrafts() {
  useDesigner.getState().load(emptyDesign());
  for (const key of Object.keys(sessionStorage)) if (key.startsWith('sp-')) sessionStorage.removeItem(key);
}

export function useSignedIn() {
  const qc = useQueryClient();
  return (u: User | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'config' });
    if (!u) forgetDrafts();
    qc.setQueryData(['me'], u);
  };
}

export const homeOf = (role: Role) => (role === 'customer' ? '/konto' : '/team');
