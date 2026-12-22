'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useDesigner } from '@/lib/store';
import type { Design, DesignSummary, Result, User } from '@/lib/types';
import { RequestForm } from './orders/request-form';
import { ResultView } from './result-view';
import { Button, Dialog, ErrorNotice, LinkButton, Loading, SelectField } from './ui';

interface Version {
  number: number;
  created_at: string;
  note: string;
  payload: Design;
  result: Result;
  simulation_id: string;
}
type Detail = DesignSummary & { order: { id: string; code: string } | null; current: Version; versions: Pick<Version, 'number' | 'created_at' | 'note'>[] };

export function DesignDetail({ id, user }: { id: string; user: User }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [number, setNumber] = useState<number | null>(null);
  const [ask, setAsk] = useState(false);
  const [request, setRequest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const d = useQuery({ queryKey: ['design', id], queryFn: () => api<Detail>(`/designs/${id}`) });
  const old = useQuery({ queryKey: ['design', id, number], queryFn: () => api<Version>(`/designs/${id}/versions/${number}`), enabled: number !== null && number !== d.data?.version });
  if (d.error) return <ErrorNotice error={d.error} retry={() => void d.refetch()} />;
  if (!d.data) return <Loading />;
  const shown = number === null || number === d.data.version ? d.data.current : old.data;
  const mine = user.role === 'customer';
  const edit = () => {
    useDesigner.getState().load(shown!.payload, mine ? { id, name: d.data.name } : null);
    router.push('/planer');
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/designs/${id}`, { method: 'DELETE' });
      if (useDesigner.getState().savedAs?.id === id) useDesigner.getState().set({ savedAs: null });
      await qc.invalidateQueries({ queryKey: ['designs'] });
      router.push('/konto');
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{d.data.name}</h1>
          <p className="mt-1 text-muted">
            {d.data.address}
            {!mine && ` · ${d.data.customer}`}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-end gap-2">
          {d.data.versions.length > 1 && (
            <SelectField label={t('Version', 'Version')} value={number ?? d.data.version} onChange={(e) => setNumber(Number(e.target.value))}>
              {d.data.versions.map((v) => (
                <option key={v.number} value={v.number}>
                  {v.number}, {dateTime(v.created_at, locale)}
                </option>
              ))}
            </SelectField>
          )}
          <Button variant="secondary" disabled={!shown} onClick={edit}>
            <Pencil className="size-4" aria-hidden /> {t('Im Planer öffnen', 'Open in the planner')}
          </Button>
          {mine &&
            (d.data.order ? (
              <LinkButton href={`/konto/vorgang/${d.data.order.id}`}>{t(`Vorgang ${d.data.order.code}`, `Order ${d.data.order.code}`)}</LinkButton>
            ) : (
              <Button onClick={() => setRequest(true)}>{t('Angebot anfordern', 'Request a quote')}</Button>
            ))}
          {mine && !user.is_demo && !d.data.order && (
            <Button variant="danger" onClick={() => setAsk(true)}>
              <Trash2 className="size-4" aria-hidden /> {t('Löschen', 'Delete')}
            </Button>
          )}
        </div>
      </div>
      {old.error ? <ErrorNotice error={old.error} /> : shown ? <ResultView key={shown.number} design={shown.payload} result={shown.result} /> : <Loading />}
      <Dialog title={t('Angebot anfordern', 'Request a quote')} open={request} onClose={() => setRequest(false)}>
        <RequestForm design={id} address={d.data.address} user={user} />
      </Dialog>
      <Dialog title={t('Entwurf löschen?', 'Delete this design?')} open={ask} onClose={() => setAsk(false)}>
        <p className="mb-4">{t('Alle Versionen und Ergebnisse werden endgültig gelöscht.', 'All versions and results will be permanently deleted.')}</p>
        {!!error && <ErrorNotice error={error} />}
        <div className="mt-4 flex gap-2">
          <Button variant="danger" busy={busy} onClick={remove}>{t('Endgültig löschen', 'Delete permanently')}</Button>
          <Button variant="secondary" onClick={() => setAsk(false)}>{t('Behalten', 'Keep')}</Button>
        </div>
      </Dialog>
    </>
  );
}
