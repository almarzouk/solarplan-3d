'use client';

import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { date, eur, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { DesignSummary, Page } from '@/lib/types';
import { useDebounced } from './designer/data';
import { Badge, Card, Choice, ErrorNotice, LinkButton, Loading, Pager, RoofPlan, TextField } from './ui';

function useDesigns(q = '', segment = '', page = 1) {
  return useQuery({
    queryKey: ['designs', q, segment, page],
    queryFn: () => api<Page<DesignSummary>>(`/designs?${new URLSearchParams({ q, segment, page: String(page) })}`),
    placeholderData: (p) => p,
  });
}

/** The customer's own designs as cards with the roof from above. */
export function MyDesigns() {
  const { t, locale } = useI18n();
  const [page, setPage] = useState(1);
  const list = useDesigns('', '', page);
  if (list.error) return <ErrorNotice error={list.error} retry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  if (!list.data.items.length)
    return (
      <Card className="grid justify-items-center gap-5 px-6 py-16 text-center">
        <p className="text-2xl font-bold">{t('Noch kein Entwurf gespeichert.', 'No design saved yet.')}</p>
        <LinkButton href="/planer">{t('Dach planen', 'Plan your roof')}</LinkButton>
      </Card>
    );
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {list.data.items.map((d) => (
          <li key={d.id}>
            <Link href={`/konto/${d.id}`} className="group flex h-full overflow-hidden rounded-3xl bg-surface transition-colors hover:bg-surface-2 sm:flex-col">
              <RoofPlan design={d.id} className="w-32 shrink-0 p-3 sm:aspect-[4/3] sm:w-full sm:p-5" />
              <span className="flex grow flex-col p-4 sm:p-5">
                <span className="text-xl leading-tight font-bold">{d.name}</span>
                <span className="mt-1 text-sm text-muted">{d.address}</span>
                {d.pv_kwh !== null && (
                  <span className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 pt-4 sm:pt-6">
                    <span className="figure-type text-2xl whitespace-nowrap sm:text-3xl">
                      {num(d.pv_kwh, locale)} <span className="text-base tracking-normal">kWh</span>
                    </span>
                    <span className="text-sm whitespace-nowrap text-muted">
                      {num(d.kwp!, locale, 1)} kWp, {t(`${pct(d.autarky!, locale)} autark`, `${pct(d.autarky!, locale)} self-sufficient`)}
                    </span>
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />
    </>
  );
}

/** All designs for planners and administrators. */
export function StaffDesigns() {
  const { t, locale } = useI18n();
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState('');
  const [page, setPage] = useState(1);
  const list = useDesigns(useDebounced(q, 300), segment, page);
  return (
    <>
      <div className="mb-6 grid items-end gap-4 md:grid-cols-[1fr_24rem]">
        <TextField label={t('Suche nach Name, Kunde oder Ort', 'Search by name, customer or place')} icon={Search} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Choice hideLegend legend={t('Art', 'Kind')} value={segment} onChange={(v) => { setSegment(v); setPage(1); }} options={[{ value: '', label: t('Alle', 'All') }, { value: 'home', label: t('Wohnhaus', 'Home') }, { value: 'business', label: t('Gewerbe', 'Business') }]} />
      </div>
      {list.error ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.items.length ? (
        <Card className="px-6 py-14 text-center text-lg font-semibold">{q || segment ? t('Kein Entwurf passt zur Suche.', 'No design matches your search.') : t('Noch kein Entwurf gespeichert.', 'No design saved yet.')}</Card>
      ) : (
        <>
          <ul className="border-b border-line">
            {list.data.items.map((d) => (
              <li key={d.id} className="border-t border-line">
                <Link href={`/team/entwuerfe/${d.id}`} className="grid grid-cols-[4.5rem_1fr] items-center gap-x-4 gap-y-1 py-3 transition-colors hover:bg-surface sm:rounded-xl lg:-mx-3 lg:grid-cols-[4.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_7.5rem] lg:gap-x-6 lg:px-3">
                  <RoofPlan design={d.id} className="h-14 w-18 rounded-xl p-1.5 max-lg:row-span-3 max-lg:self-start" />
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{d.name}</span>
                    <span className="block truncate text-sm text-muted">{d.address}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 max-lg:text-sm">
                    {d.customer} {d.segment === 'business' && <Badge>{t('Gewerbe', 'Business')}</Badge>}
                  </span>
                  {d.pv_kwh !== null && (
                    <span className="max-lg:hidden">
                      <span className="block font-semibold">{num(d.pv_kwh, locale)} kWh</span>
                      <span className="block text-sm text-muted">
                        {num(d.kwp!, locale, 1)} kWp, {t(`${pct(d.autarky!, locale)} autark`, `${pct(d.autarky!, locale)} self-suff.`)}
                      </span>
                    </span>
                  )}
                  {d.total !== null && (
                    <span className="max-lg:text-sm lg:text-right">
                      <span className="font-semibold lg:block">{eur(d.total, locale)}</span>
                      <span className="text-sm text-muted">
                        <span className="lg:hidden">{d.segment === 'business' && t(' netto', ' excl. VAT')}, </span>
                        <span className="max-lg:hidden">{d.segment === 'business' && t('netto, ', 'excl. VAT, ')}</span>
                        {date(d.updated_at, locale)}
                      </span>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />
        </>
      )}
    </>
  );
}
