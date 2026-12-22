'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { date, eur, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { DesignSummary, Page } from '@/lib/types';
import { useDebounced } from './designer/data';
import { Badge, Card, ErrorNotice, LinkButton, Loading, Pager, SelectField, Table, td, TextField } from './ui';

export function DesignList({ base, staff }: { base: string; staff?: boolean }) {
  const { t, locale } = useI18n();
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ['designs', search, segment, page],
    queryFn: () => api<Page<DesignSummary>>(`/designs?${new URLSearchParams({ q: search, segment, page: String(page) })}`),
    placeholderData: (p) => p,
  });
  const filtered = !!(search || segment);
  return (
    <div className="grid gap-4">
      {staff && (
        <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
          <TextField label={t('Suche nach Name, Kunde oder Ort', 'Search by name, customer or place')} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <SelectField label={t('Art', 'Kind')} value={segment} onChange={(e) => { setSegment(e.target.value); setPage(1); }}>
            <option value="">{t('Alle', 'All')}</option>
            <option value="home">{t('Wohnhaus', 'Home')}</option>
            <option value="business">{t('Gewerbe', 'Business')}</option>
          </SelectField>
        </div>
      )}
      {list.error ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.items.length ? (
        <Card className="p-10 text-center">
          <p className="mb-4 text-lg font-semibold">{filtered ? t('Kein Entwurf passt zur Suche.', 'No design matches your search.') : t('Noch kein Entwurf gespeichert.', 'No design saved yet.')}</p>
          {!staff && <LinkButton href="/planer">{t('Dach planen', 'Plan your roof')}</LinkButton>}
        </Card>
      ) : (
        <Card className="p-0">
          <Table label={t('Entwürfe', 'Designs')} head={[t('Entwurf', 'Design'), ...(staff ? [t('Kunde', 'Customer')] : []), t('Leistung', 'Power'), t('Ertrag', 'Yield'), t('Autarkie', 'Self-suff.'), t('Preis', 'Price'), t('Geändert', 'Changed')]}>
            {list.data.items.map((d) => (
              <tr key={d.id} className="hover:bg-petrol-50/60">
                <td className={td}>
                  <Link href={`${base}/${d.id}`} className="font-semibold text-petrol-700 underline-offset-2 hover:underline">{d.name}</Link>
                  <span className="block text-sm text-muted">{d.address}</span>
                </td>
                {staff && <td className={td}>{d.customer} {d.segment === 'business' && <Badge>{t('Gewerbe', 'Business')}</Badge>}</td>}
                <td className={`${td} tabular whitespace-nowrap`}>{d.kwp !== null && `${num(d.kwp, locale, 1)} kWp`}</td>
                <td className={`${td} tabular whitespace-nowrap`}>{d.pv_kwh !== null && `${num(d.pv_kwh, locale)} kWh`}</td>
                <td className={`${td} tabular`}>{d.autarky !== null && pct(d.autarky, locale)}</td>
                <td className={`${td} tabular whitespace-nowrap`}>{d.total !== null && eur(d.total, locale)}{d.total !== null && d.segment === 'business' && <span className="block text-sm text-muted">{t('netto', 'excl. VAT')}</span>}</td>
                <td className={`${td} whitespace-nowrap`}>{date(d.updated_at, locale)}</td>
              </tr>
            ))}
          </Table>
          <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />
        </Card>
      )}
    </div>
  );
}
