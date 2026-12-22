'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useDebounced } from '@/components/designer/data';
import { Badge, Card, ErrorNotice, Loading, Pager, SelectField, Table, td, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, eur } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { daysUntil, STATES, statusText, statusTone, type OrderSummary } from '@/lib/orders';
import type { Page } from '@/lib/types';

type List = Page<OrderSummary> & { counts: Partial<Record<string, number>> };

function useNext() {
  const { t, locale } = useI18n();
  /** The one thing worth knowing about an order in a list. */
  return (o: OrderSummary) => {
    if (o.status === 'scheduled') return t(`Montage ab ${date(o.starts_on!, locale)}`, `Installation from ${date(o.starts_on!, locale)}`);
    if (o.status !== 'commissioned') return t(`Letzte Änderung ${date(o.updated_at, locale)}`, `Last change ${date(o.updated_at, locale)}`);
    if (o.registered_at) return t(`Seit ${date(o.commissioned_on!, locale)}, im Register eingetragen`, `Since ${date(o.commissioned_on!, locale)}, registered`);
    const late = daysUntil(o.registration_due!) < 0;
    return late ? t(`Registereintrag überfällig seit ${date(o.registration_due!, locale)}`, `Registration overdue since ${date(o.registration_due!, locale)}`) : t(`Registereintrag bis ${date(o.registration_due!, locale)}`, `Register by ${date(o.registration_due!, locale)}`);
  };
}

export function CustomerOrders() {
  const { t, locale } = useI18n();
  const next = useNext();
  const q = useQuery({ queryKey: ['orders', 'mine'], queryFn: () => api<List>('/projects') });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  if (!q.data.items.length)
    return <Card className="p-6 text-muted">{t('Noch keine Anfrage. Öffnen Sie einen gespeicherten Entwurf und fordern Sie dort ein Angebot an.', 'No request yet. Open a saved design and ask for a quote there.')}</Card>;
  return (
    <ul className="grid gap-3">
      {q.data.items.map((o) => (
        <li key={o.id}>
          <Link href={`/konto/vorgang/${o.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-line bg-white p-5 transition-colors hover:border-petrol-600">
            <span className="min-w-52 grow">
              <span className="block font-semibold">{o.design}</span>
              <span className="block text-sm text-muted">{o.address}</span>
            </span>
            <span className="text-sm text-muted">{next(o)}</span>
            {o.total !== null && <span className="tabular font-semibold">{eur(o.total, locale)} <span className="text-sm font-normal text-muted">{t('brutto', 'incl. VAT')}</span></span>}
            <Badge tone={statusTone(o.status)}>{statusText(o.status, t)}</Badge>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function StaffOrders() {
  const { t, locale } = useI18n();
  const next = useNext();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ['orders', search, status, page],
    queryFn: () => api<List>(`/projects?${new URLSearchParams({ q: search, status, page: String(page) })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
        <TextField label={t('Suche nach Kunde oder Ort', 'Search by customer or place')} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <SelectField label={t('Stand', 'Stage')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('Alle', 'All')}</option>
          {STATES.map((s) => (
            <option key={s} value={s}>
              {statusText(s, t)} ({list.data?.counts[s] ?? 0})
            </option>
          ))}
        </SelectField>
      </div>
      {list.error ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.items.length ? (
        <Card className="p-10 text-center text-lg font-semibold">{search || status ? t('Kein Vorgang passt zur Auswahl.', 'No order matches your selection.') : t('Noch keine Anfrage.', 'No request yet.')}</Card>
      ) : (
        <Card className="p-0">
          <Table label={t('Vorgänge', 'Orders')} head={[t('Vorgang', 'Order'), t('Kunde', 'Customer'), t('Stand', 'Stage'), t('Planung', 'Planner'), t('Preis brutto', 'Price incl. VAT')]}>
            {list.data.items.map((o) => (
              <tr key={o.id} className="hover:bg-petrol-50/60">
                <td className={`${td} whitespace-nowrap`}>
                  <Link href={`/team/vorgaenge/${o.id}`} className="tabular font-semibold text-petrol-700 underline-offset-2 hover:underline">{o.code}</Link>
                </td>
                <td className={td}>
                  {o.customer}
                  <span className="block text-sm text-muted">{o.address}</span>
                </td>
                <td className={td}>
                  <Badge tone={statusTone(o.status)}>{statusText(o.status, t)}</Badge>
                  <span className="mt-1 block text-sm text-muted">{next(o)}</span>
                </td>
                <td className={td}>{o.planner ?? t('offen', 'open')}</td>
                <td className={`${td} tabular whitespace-nowrap`}>{o.total !== null && eur(o.total, locale)}</td>
              </tr>
            ))}
          </Table>
          <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />
        </Card>
      )}
    </div>
  );
}
