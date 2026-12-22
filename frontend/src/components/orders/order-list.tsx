'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Search } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useDebounced } from '@/components/designer/data';
import { Badge, buttonClass, Card, ErrorNotice, Loading, Pager, RoofPlan, stepBar, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, eur } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { daysUntil, STAGE, STATES, statusText, statusTone, type OrderStatus, type OrderSummary } from '@/lib/orders';
import type { Page } from '@/lib/types';

type List = Page<OrderSummary> & { counts: Partial<Record<string, number>> };
const useMine = () => useQuery({ queryKey: ['orders', 'mine'], queryFn: () => api<List>('/projects') });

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

/** What the customer should do next, if anything. */
export function NextStep() {
  const { t, locale } = useI18n();
  const items = useMine().data?.items ?? [];
  const quote = items.find((o) => o.status === 'quoted');
  const register = items.find((o) => o.status === 'commissioned' && !o.registered_at);
  const o = quote ?? register;
  if (!o) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-3xl bg-sun px-5 py-5 sm:px-7">
      <div>
        <p className="text-xl font-bold">{o === quote ? t(`Ihr Angebot für „${o.design}“ wartet auf Sie`, `Your quote for “${o.design}” is waiting`) : t(`Tragen Sie „${o.design}“ ins Register ein`, `Register “${o.design}”`)}</p>
        <p className="mt-0.5">{o === quote ? t('Lesen Sie es in Ruhe und entscheiden Sie dann.', 'Take your time to read it, then decide.') : t(`Die Frist im Marktstammdatenregister endet am ${date(o.registration_due!, locale)}.`, `The deadline in the national register ends on ${date(o.registration_due!, locale)}.`)}</p>
      </div>
      <Link href={`/konto/vorgang/${o.id}`} className={buttonClass('dark')}>
        {o === quote ? t('Angebot lesen', 'Read the quote') : t('Zum Vorgang', 'Open the order')} <ArrowRight className="size-4.5" aria-hidden />
      </Link>
    </div>
  );
}

export function CustomerOrders() {
  const { t, locale } = useI18n();
  const next = useNext();
  const q = useMine();
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  if (!q.data.items.length)
    return <Card className="p-6 text-muted">{t('Noch keine Anfrage. Öffnen Sie einen gespeicherten Entwurf und fordern Sie dort ein Angebot an.', 'No request yet. Open a saved design and ask for a quote there.')}</Card>;
  return (
    <ul className="border-b border-line">
      {q.data.items.map((o) => (
        <li key={o.id} className="border-t border-line">
          <Link href={`/konto/vorgang/${o.id}`} className="group grid items-center gap-x-10 gap-y-3 py-5 transition-colors hover:bg-surface sm:-mx-4 sm:rounded-2xl sm:px-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_9rem_auto]">
            <span className="min-w-0">
              <span className="block text-lg leading-snug font-bold">{o.design}</span>
              <span className="block text-sm text-muted">{o.address}</span>
            </span>
            <span>
              <span className="flex items-center justify-between gap-4">
                <Badge tone={statusTone(o.status)}>{statusText(o.status, t)}</Badge>
                <span className="text-right text-sm text-muted">{next(o)}</span>
              </span>
              {STAGE[o.status] >= 0 && (
                <span className="mt-2.5 grid grid-cols-6 gap-1" aria-hidden>
                  {Array.from({ length: 6 }, (_, i) => (
                    <span key={i} className={stepBar(i, o.registered_at ? 6 : STAGE[o.status])} />
                  ))}
                </span>
              )}
            </span>
            <span className="lg:text-right">
              {o.total !== null && (
                <>
                  <span className="text-lg font-bold">{eur(o.total, locale)}</span> <span className="text-sm text-muted lg:block">{t('brutto', 'incl. VAT')}</span>
                </>
              )}
            </span>
            <ArrowRight className="size-5 transition-transform group-hover:translate-x-1 max-lg:hidden" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const pill = 'flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold whitespace-nowrap transition-colors hover:bg-line aria-pressed:bg-ink aria-pressed:text-white';

/** `recent`: only the newest ones, without search and pages. */
export function StaffOrders({ recent }: { recent?: boolean }) {
  const { t, locale } = useI18n();
  const next = useNext();
  const [q, setQ] = useState('');
  const start = useSearchParams().get('stand');
  const [status, setStatus] = useState(() => (STATES as string[]).includes(start ?? '') && !recent ? start! : '');
  const [page, setPage] = useState(1);
  const search = useDebounced(q, 300);
  const list = useQuery({
    queryKey: ['orders', search, status, page],
    queryFn: () => api<List>(`/projects?${new URLSearchParams({ q: search, status, page: String(page) })}`),
    placeholderData: keepPreviousData,
  });
  const counts = list.data?.counts;
  const all = Object.values(counts ?? {}).reduce<number>((a, n) => a + (n ?? 0), 0);
  const show = (s: string) => () => {
    setStatus(s);
    setPage(1);
  };
  return (
    <>
      {!recent && (
        <div className="mb-6 grid gap-4">
          <div className="max-w-xl">
            <TextField label={t('Suche nach Kunde oder Ort', 'Search by customer or place')} icon={Search} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <div role="group" aria-label={t('Stand', 'Stage')} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            <button type="button" aria-pressed={!status} onClick={show('')} className={pill}>
              {t('Alle', 'All')} {counts && <span className="font-normal">{all}</span>}
            </button>
            {STATES.map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={show(s)} className={pill}>
                {statusText(s, t)} {counts && <span className="font-normal">{counts[s] ?? 0}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {list.error ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.items.length ? (
        <Card className="px-6 py-14 text-center text-lg font-semibold">{search || status ? t('Kein Vorgang passt zur Auswahl.', 'No order matches your selection.') : t('Noch keine Anfrage.', 'No request yet.')}</Card>
      ) : (
        <>
          <ul className={clsx('border-b border-line transition-opacity', list.isPlaceholderData && 'opacity-60')}>
            {list.data.items.slice(0, recent ? 8 : undefined).map((o) => (
              <li key={o.id} className="border-t border-line">
                <Link href={`/team/vorgaenge/${o.id}`} className="grid grid-cols-[4.5rem_1fr] items-center gap-x-4 gap-y-1.5 py-3 transition-colors hover:bg-surface sm:rounded-xl lg:-mx-3 lg:grid-cols-[4.5rem_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_6.5rem] lg:gap-x-6 lg:px-3">
                  <RoofPlan design={o.design_id} className="h-14 w-18 rounded-xl p-1.5 max-lg:row-span-3 max-lg:self-start" />
                  <span className="min-w-0">
                    <span className="block font-bold">{o.customer}</span>
                    <span className="block text-sm text-muted">
                      {o.code}, {o.address}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Badge tone={statusTone(o.status)}>{statusText(o.status, t)}</Badge>
                    <span className="text-sm text-muted lg:basis-full">{next(o)}</span>
                  </span>
                  <span className="text-sm max-lg:hidden">
                    <span className="block text-muted">{t('Planung', 'Planner')}</span>
                    <span className="font-semibold">{o.planner ?? t('offen', 'open')}</span>
                  </span>
                  <span className="lg:text-right">
                    {o.total !== null && (
                      <>
                        <span className="font-bold">{eur(o.total, locale)}</span> <span className="text-sm text-muted lg:block">{t('brutto', 'incl. VAT')}</span>
                      </>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {!recent && <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />}
        </>
      )}
    </>
  );
}

export const stageLink = (s: OrderStatus) => `/team/vorgaenge?stand=${s}`;
