'use client';

import { useQuery } from '@tanstack/react-query';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, Card, ErrorNotice, Loading, SelectField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';

type Status = 'in_force' | 'pending_approval' | 'unverified';
interface Segment {
  below_kw: number;
  kind: 'fixed' | 'market_value' | 'direct';
  ct?: number;
  market_value_ct?: number;
  deduction_ct?: number;
  reference_ct?: number;
  cap?: number | null;
}
interface Tariff {
  code: string;
  name: string;
  valid_from: string;
  valid_to: string;
  status: Status;
  rules: { years: number; cap?: number; tiers?: { to_kw: number; ct: number }[]; segments?: Segment[] };
  source_url: string;
  note: string;
  is_active: boolean;
}

export default function Page() {
  const { t, locale } = useI18n();
  const { user } = useUser();
  const q = useQuery({ queryKey: ['tariffs'], queryFn: () => api<Tariff[]>('/admin/tariffs') });
  const { save, busy, error } = useSave('tariffs');
  const status: Record<Status, string> = { in_force: t('in Kraft', 'in force'), pending_approval: t('Genehmigung ausstehend', 'approval pending'), unverified: t('ungeprüft', 'unverified') };
  const kind = { fixed: t('feste Vergütung', 'fixed payment'), market_value: t('Marktwert', 'market value'), direct: t('Direktvermarktung', 'direct marketing') };
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  return (
    <>
      <h1 className="mb-2 text-3xl font-bold">{t('Einspeiseregeln', 'Feed-in rules')}</h1>
      <p className="mb-6 max-w-prose text-muted">{t('Das Datum der Inbetriebnahme entscheidet, welche Fassung gilt. Jedes Ergebnis speichert die verwendete Fassung.', 'The commissioning date decides which version applies. Every result stores the version it used.')}</p>
      {!!error && <ErrorNotice error={error} />}
      <div className="grid gap-4">
        {q.data.map((x) => (
          <Card key={x.code}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{x.name}</h2>
                <p className="text-sm text-muted">{x.code}, {date(x.valid_from, locale)} – {date(x.valid_to, locale)}</p>
              </div>
              <span className="flex gap-2">
                <Badge tone={x.status === 'in_force' ? 'ok' : 'warn'}>{status[x.status]}</Badge>
                {!x.is_active && <Badge>{t('abgeschaltet', 'switched off')}</Badge>}
              </span>
            </div>
            <ul className="tabular mt-3 grid gap-1 text-[0.95rem]">
              {x.rules.tiers?.map((s) => <li key={s.to_kw}>{t('bis', 'up to')} {s.to_kw} kW: {num(s.ct, locale, 2)} ct/kWh{x.rules.cap ? t(`, Einspeisung bis ${pct(x.rules.cap, locale)}`, `, feed-in up to ${pct(x.rules.cap, locale)}`) : ''}</li>)}
              {x.rules.segments?.map((s) => (
                <li key={s.below_kw}>
                  {t('unter', 'below')} {s.below_kw} kW: {kind[s.kind]}, {num(s.kind === 'fixed' ? s.ct! : s.kind === 'market_value' ? s.market_value_ct! - (s.deduction_ct ?? 0) : s.reference_ct!, locale, 2)} ct/kWh
                  {s.cap ? t(`, Einspeisung bis ${pct(s.cap, locale)}`, `, feed-in up to ${pct(s.cap, locale)}`) : ''}
                </li>
              ))}
            </ul>
            <p className="mt-3 max-w-prose text-sm text-muted">
              {x.note} <a href={x.source_url} target="_blank" rel="noreferrer" className="text-petrol-700 underline">{t('Quelle', 'Source')}</a>
            </p>
            {user?.role === 'admin' && (
              <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                <div className="w-64">
                  <SelectField label={t('Status', 'Status')} disabled={busy} value={x.status} onChange={(e) => void save(`/admin/tariffs/${x.code}`, 'PATCH', { status: e.target.value, is_active: x.is_active })}>
                    {Object.entries(status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </SelectField>
                </div>
                <Button variant="secondary" disabled={busy} onClick={() => void save(`/admin/tariffs/${x.code}`, 'PATCH', { status: x.status, is_active: !x.is_active })}>{x.is_active ? t('Abschalten', 'Switch off') : t('Einschalten', 'Switch on')}</Button>
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
