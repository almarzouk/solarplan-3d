'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';

/** Send a change, then reload the lists it belongs to. */
export function useSave(key: string) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async (path: string, method: string, body: unknown): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method, body });
      await qc.invalidateQueries({ queryKey: [key] });
      await qc.invalidateQueries({ queryKey: ['config'] });
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}
