'use client';

import { useQuery } from '@tanstack/react-query';
import { JobList } from '@/components/orders/job';
import { StaffOrders } from '@/components/orders/order-list';
import { Card, ErrorNotice, Loading } from '@/components/ui';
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
  return (
    <>
      <h1 className="mb-6 text-3xl font-bold">{user?.role === 'installer' ? t('Meine Termine', 'My appointments') : t('Übersicht', 'Overview')}</h1>
      {user?.role === 'installer' ? <JobList /> : <Figures />}
    </>
  );
}

function Figures() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/admin/overview') });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const { home, business } = q.data.designs;
  const n = (s: OrderStatus) => q.data.projects[s] ?? 0;
  const orders: [string, number, string][] = [
    [t('Zu prüfen', 'To review'), n('requested') + n('review'), t(`${n('requested')} davon neu`, `${n('requested')} of them new`)],
    [t('Angebote offen', 'Open quotes'), n('quoted'), t('warten auf Antwort', 'waiting for an answer')],
    [t('Ohne Termin', 'Without a date'), n('accepted'), t('beauftragt', 'ordered')],
    [t('Montagen geplant', 'Installations planned'), n('scheduled'), ''],
    [t('Registereinträge', 'Registrations'), q.data.registrations_due, t('Frist in 14 Tagen oder vorbei', 'due within 14 days or overdue')],
  ];
  const items: [string, string, string][] = [
    [t('Wohnhäuser', 'Homes'), num(home?.count ?? 0, locale), `${num(home?.kwp ?? 0, locale)} kWp`],
    [t('Gewerbe', 'Businesses'), num(business?.count ?? 0, locale), `${num(business?.kwp ?? 0, locale)} kWp`],
    [t('Kundenkonten', 'Customer accounts'), num(q.data.customers, locale), ''],
    [t('Berechnungen in 7 Tagen', 'Calculations in 7 days'), num(q.data.simulations_7d, locale), t(`${q.data.failed_7d} fehlgeschlagen`, `${q.data.failed_7d} failed`)],
  ];
  return (
    <>
      <Card className="mb-4 p-6">
        <dl className="grid grid-cols-2 gap-6 sm:grid-cols-3 xl:grid-cols-5">
          {orders.map(([k, v, note]) => (
            <div key={k}>
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="tabular font-display text-3xl font-bold">{num(v, locale)}</dd>
              <dd className="text-sm text-muted">{note}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card className="mb-10 p-6">
        <dl className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {items.map(([k, v, n]) => (
            <div key={k}>
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="tabular font-display text-3xl font-bold">{v}</dd>
              <dd className="tabular text-sm text-muted">{n}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <h2 className="mb-3 text-xl font-bold">{t('Zuletzt geändert', 'Recently changed')}</h2>
      <StaffOrders />
    </>
  );
}
