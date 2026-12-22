'use client';

import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { JobList } from '@/components/orders/job';
import { stageLink, StaffOrders } from '@/components/orders/order-list';
import { ErrorNotice, Loading, PageHead } from '@/components/ui';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { OrderStatus } from '@/lib/orders';
import { useUser } from '@/lib/session';

interface Overview {
  designs: Partial<Record<'home' | 'business', { count: number; kwp: number }>>;
  projects: Partial<Record<OrderStatus, number>>;
  registrations_due: number;
  customers: number;
  simulations_7d: number;
  failed_7d: number;
}

export default function Page() {
  const { t } = useI18n();
  const { user } = useUser();
  return user?.role === 'installer' ? (
    <>
      <PageHead title={t('Meine Termine', 'My appointments')} />
      <JobList />
    </>
  ) : (
    <>
      <PageHead title={t('Übersicht', 'Overview')} />
      <Figures />
    </>
  );
}

function Figures() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/admin/overview') });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const n = (s: OrderStatus) => q.data.projects[s] ?? 0;
  // In the order of the process. Yellow where the next step is ours.
  const stages: { label: string; count: number; note: string; link: OrderStatus; ours?: boolean }[] = [
    { label: t('Zu prüfen', 'To review'), count: n('requested') + n('review'), note: t(`${n('requested')} davon neu`, `${n('requested')} of them new`), link: n('requested') ? 'requested' : 'review', ours: true },
    { label: t('Angebote offen', 'Open quotes'), count: n('quoted'), note: t('warten auf Antwort', 'waiting for an answer'), link: 'quoted' },
    { label: t('Ohne Termin', 'Without a date'), count: n('accepted'), note: t('sind beauftragt', 'have been ordered'), link: 'accepted', ours: true },
    { label: t('Montagen geplant', 'Installations planned'), count: n('scheduled'), note: t('haben einen Termin', 'have a date'), link: 'scheduled' },
    { label: t('Registereinträge', 'Registrations'), count: q.data.registrations_due, note: t('Frist in 14 Tagen oder vorbei', 'due within 14 days or overdue'), link: 'commissioned' },
  ];
  const { home, business } = q.data.designs;
  const kinds = [
    { label: t('Wohnhäuser', 'Homes'), count: home?.count ?? 0, kwp: home?.kwp ?? 0, color: 'bg-sun' },
    { label: t('Gewerbe', 'Businesses'), count: business?.count ?? 0, kwp: business?.kwp ?? 0, color: 'bg-ink' },
  ];
  const kwp = kinds.reduce((a, k) => a + k.kwp, 0);
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {stages.map((s) => (
          <li key={s.link}>
            <Link href={stageLink(s.link)} className={clsx('group flex h-full items-center gap-x-4 rounded-3xl px-5 py-4 transition-colors sm:flex-wrap sm:content-start sm:justify-between sm:py-5', s.ours && s.count ? 'bg-sun hover:bg-sun-deep' : 'bg-surface hover:bg-surface-2')}>
              <span className="figure-type min-w-10 text-4xl sm:text-5xl">{num(s.count, locale)}</span>
              <span className="grow sm:order-last sm:mt-4 sm:basis-full">
                <span className="block leading-snug font-bold">{s.label}</span>
                <span className={clsx('block text-sm', !(s.ours && s.count) && 'text-muted')}>{s.note}</span>
              </span>
              <ArrowRight className="size-5 shrink-0 transition-transform group-hover:translate-x-1 sm:self-start" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>

      <section className="mt-12 grid gap-x-14 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <h2 className="text-2xl font-bold">{t(`${num(kwp, locale)} kWp geplant`, `${num(kwp, locale)} kWp planned`)}</h2>
          <div className="mt-5 flex h-9 gap-0.5" aria-hidden>
            {kinds.map((k) => k.kwp > 0 && <span key={k.label} className={clsx('min-w-1.5 first:rounded-l-xl last:rounded-r-xl', k.color)} style={{ flexGrow: k.kwp }} />)}
          </div>
          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-2">
            {kinds.map((k) => (
              <div key={k.label} className="flex items-baseline gap-2.5">
                <dt className="flex items-center gap-2.5 font-semibold">
                  <span className={clsx('size-3 rounded-[3px]', k.color)} aria-hidden /> {k.label}
                </dt>
                <dd className="text-muted">{t(`${num(k.kwp, locale)} kWp in ${num(k.count, locale)} Entwürfen`, `${num(k.kwp, locale)} kWp in ${num(k.count, locale)} designs`)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <dl className="content-end self-end">
          {(
            [
              [t('Kundenkonten', 'Customer accounts'), num(q.data.customers, locale)],
              [t('Berechnungen in 7 Tagen', 'Calculations in 7 days'), num(q.data.simulations_7d, locale)],
              [t('davon fehlgeschlagen', 'of these failed'), num(q.data.failed_7d, locale)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-5 border-t border-line py-2.5 last:border-b">
              <dt className="text-muted">{k}</dt>
              <dd className="font-bold">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-14">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-2xl font-bold">{t('Zuletzt geändert', 'Recently changed')}</h2>
          <Link href="/team/vorgaenge" className="link">
            {t('Alle Vorgänge', 'All orders')}
          </Link>
        </div>
        <StaffOrders recent />
      </section>
    </>
  );
}
