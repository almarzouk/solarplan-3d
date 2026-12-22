'use client';

import { useQuery } from '@tanstack/react-query';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, ErrorNotice, Loading, PageHead, SelectField } from '@/components/ui';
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
  const rates = (x: Tariff) =>
    x.rules.segments
      ? x.rules.segments.map((s) => ({
          size: t(`unter ${num(s.below_kw, locale)} kW`, `below ${num(s.below_kw, locale)} kW`),
          ct: s.kind === 'fixed' ? s.ct! : s.kind === 'market_value' ? s.market_value_ct! - (s.deduction_ct ?? 0) : s.reference_ct!,
          kind: kind[s.kind],
          cap: s.cap,
        }))
      : (x.rules.tiers ?? []).map((s) => ({ size: t(`bis ${num(s.to_kw, locale)} kW`, `up to ${num(s.to_kw, locale)} kW`), ct: s.ct, kind: kind.fixed, cap: x.rules.cap }));
  return (
    <>
      <PageHead title={t('Einspeiseregeln', 'Feed-in rules')} text={t('Das Datum der Inbetriebnahme entscheidet, welche Fassung gilt. Jedes Ergebnis speichert die verwendete Fassung.', 'The commissioning date decides which version applies. Every result stores the version it used.')} />
      {!!error && <div className="mb-6"><ErrorNotice error={error} /></div>}
      <ul className="border-b border-line">
        {q.data.map((x) => (
          <li key={x.code} className="grid gap-x-12 gap-y-6 border-t border-line py-8 xl:grid-cols-[17rem_minmax(0,1fr)]">
            <div>
              <h2 className="text-xl leading-snug font-bold">{x.name}</h2>
              <p className="mt-1 text-sm text-muted">
                {date(x.valid_from, locale)} – {date(x.valid_to, locale)}
                <br />
                {x.code}
              </p>
              <p className="mt-3 flex flex-wrap gap-2">
                <Badge tone={x.status === 'in_force' ? 'ok' : 'warn'}>{status[x.status]}</Badge>
                {!x.is_active && <Badge>{t('abgeschaltet', 'switched off')}</Badge>}
              </p>
            </div>
            <div className="grid gap-5">
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {rates(x).map((r) => (
                  <div key={r.size} className="rounded-2xl bg-surface p-4">
                    <dt className="text-sm font-semibold">{r.size}</dt>
                    <dd>
                      <span className="mt-2 block">
                        <span className="figure-type text-2xl">{num(r.ct, locale, 2)}</span> <span className="text-sm">ct/kWh</span>
                      </span>
                      <span className="mt-1 block text-sm text-muted">
                        {r.kind}
                        {r.cap ? t(`, höchstens ${pct(r.cap, locale)} der Leistung`, `, at most ${pct(r.cap, locale)} of the capacity`) : ''}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="max-w-prose text-sm text-muted">
                {x.note} <a href={x.source_url} target="_blank" rel="noreferrer" className="link">{t('Quelle', 'Source')}</a>
              </p>
              {user?.role === 'admin' && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-full max-w-72">
                    <SelectField label={t('Status', 'Status')} disabled={busy} value={x.status} onChange={(e) => void save(`/admin/tariffs/${x.code}`, 'PATCH', { status: e.target.value, is_active: x.is_active })}>
                      {Object.entries(status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </SelectField>
                  </div>
                  <Button variant="secondary" disabled={busy} onClick={() => void save(`/admin/tariffs/${x.code}`, 'PATCH', { status: x.status, is_active: !x.is_active })}>{x.is_active ? t('Abschalten', 'Switch off') : t('Einschalten', 'Switch on')}</Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
