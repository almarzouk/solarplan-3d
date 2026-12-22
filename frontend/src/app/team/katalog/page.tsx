'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, Check, Dialog, ErrorNotice, Loading, NumberField, PageHead, Table, td, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, eur, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';

interface Prices {
  base_eur: number;
  pv_tiers: { to_kwp: number; eur_per_kwp: number }[];
  flat_mount_per_kwp: number;
  battery_base: number;
  battery_per_kwh: number;
  inverter_replacement_base: number;
  inverter_replacement_per_kw: number;
}
interface Item {
  code: string;
  kind: 'module' | 'inverter' | 'battery';
  name: string;
  is_active: boolean;
  data: Record<string, number>;
}
interface Catalog {
  items: Item[];
  price_lists: { code: string; valid_from: string; data: Prices }[];
}

export default function Page() {
  const { t, locale } = useI18n();
  const { user } = useUser();
  const admin = user?.role === 'admin';
  const q = useQuery({ queryKey: ['catalog'], queryFn: () => api<Catalog>('/admin/catalog') });
  const { save, busy, error } = useSave('catalog');
  const [open, setOpen] = useState(false);
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const [current, ...earlier] = q.data.price_lists;
  const of = (kind: Item['kind']) => q.data.items.filter((i) => i.kind === kind);
  const lines: [string, string][] = current
    ? [
        [t('Grundpreis', 'Base price'), eur(current.data.base_eur, locale)],
        ...current.data.pv_tiers.map((x): [string, string] => [t(`Anlage bis ${num(x.to_kwp, locale)} kWp`, `System up to ${num(x.to_kwp, locale)} kWp`), `${eur(x.eur_per_kwp, locale)}/kWp`]),
        [t('Zuschlag Flachdach', 'Flat roof surcharge'), `${eur(current.data.flat_mount_per_kwp, locale)}/kWp`],
        [t('Speicher', 'Battery'), `${eur(current.data.battery_base, locale)} + ${eur(current.data.battery_per_kwh, locale)}/kWh`],
      ]
    : [];
  const row = (i: Item, data: string) => (
    <li key={i.code} className="border-b border-line">
      {admin ? (
        <Check label={i.name} hint={`${data}, ${i.code}`} checked={i.is_active} onChange={(is_active) => !busy && void save(`/admin/catalog/${i.code}`, 'PATCH', { is_active })} />
      ) : (
        <span className="flex min-h-14 items-center justify-between gap-4 py-1.5">
          <span>
            <span className="block text-sm font-semibold">{i.name}</span>
            <span className="block text-sm text-muted">
              {data}, {i.code}
            </span>
          </span>
          {!i.is_active && <Badge>{t('aus', 'off')}</Badge>}
        </span>
      )}
    </li>
  );
  return (
    <div className="grid gap-14">
      <section>
        <PageHead title={t('Katalog und Preise', 'Catalogue and prices')} text={t('Preislisten werden nie geändert. Eine neue Liste löst die alte ab ihrem Datum ab; alte Ergebnisse behalten ihre Preise.', 'Price lists are never edited. A new list replaces the old one from its date; earlier results keep their prices.')}>
          {admin && <Button onClick={() => setOpen(true)}>{t('Neue Preisliste', 'New price list')}</Button>}
        </PageHead>
        {current && (
          <div className="grid gap-x-12 gap-y-5 rounded-3xl bg-surface p-5 sm:p-7 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <div>
              <h2 className="text-2xl font-bold">{current.code}</h2>
              <p className="mt-1 text-muted">{t(`Gültig ab ${date(current.valid_from, locale)}`, `Valid from ${date(current.valid_from, locale)}`)}</p>
            </div>
            <dl className="grid gap-x-12 sm:grid-cols-2">
              {lines.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
                  <dt>{k}</dt>
                  <dd className="font-bold whitespace-nowrap">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {earlier.length > 0 && (
          <div className="mt-6">
            <Table label={t('Weitere Preislisten', 'Other price lists')} head={[t('Liste', 'List'), t('Gültig ab', 'Valid from'), t('Grundpreis', 'Base'), t('Anlage je kWp', 'System per kWp')]}>
              {earlier.map((p) => (
                <tr key={p.code}>
                  <td className={`${td} font-semibold`}>{p.code}</td>
                  <td className={td}>{date(p.valid_from, locale)}</td>
                  <td className={td}>{eur(p.data.base_eur, locale)}</td>
                  <td className={td}>{p.data.pv_tiers.map((x) => eur(x.eur_per_kwp, locale)).join(', ')}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </section>
      {!!error && !open && <ErrorNotice error={error} />}
      <section>
        <h2 className="mb-5 text-2xl font-bold">{t('Module', 'Modules')}</h2>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {of('module').map((i) => (
            <li key={i.code} className="flex items-center gap-5 rounded-3xl bg-surface p-5">
              <ModulePicture width={i.data.width} height={i.data.height} />
              <div className="grow">
                <p className="leading-snug font-bold">{i.name}</p>
                <p className="mt-1 text-sm text-muted">
                  {num(i.data.width, locale, 3)} × {num(i.data.height, locale, 3)} m, {i.code}
                </p>
                {admin ? <Check label={t('Im Angebot', 'On offer')} checked={i.is_active} onChange={(is_active) => !busy && void save(`/admin/catalog/${i.code}`, 'PATCH', { is_active })} /> : !i.is_active && <Badge>{t('aus', 'off')}</Badge>}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-3 text-2xl font-bold">{t('Wechselrichter', 'Inverters')}</h2>
        <ul className="grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-3">{of('inverter').map((i) => row(i, `${num(i.data.ac_kw, locale)} kW`))}</ul>
      </section>
      <section>
        <h2 className="mb-3 text-2xl font-bold">{t('Speicher', 'Batteries')}</h2>
        <ul className="grid gap-x-10 border-t border-line sm:grid-cols-2 xl:grid-cols-3">{of('battery').map((i) => row(i, `${num(i.data.capacity_kwh, locale, 1)} kWh`))}</ul>
      </section>
      <Dialog title={t('Neue Preisliste', 'New price list')} open={open} onClose={() => setOpen(false)}>
        <PriceForm start={q.data.price_lists[0]?.data} busy={busy} error={error} onSave={async (b) => (await save('/admin/price-lists', 'POST', b)) && setOpen(false)} />
      </Dialog>
    </div>
  );
}

/** The module in its true proportions, six cells wide. */
function ModulePicture({ width, height }: { width: number; height: number }) {
  return (
    <svg viewBox={`-0.02 -0.02 ${width + 0.04} ${height + 0.04}`} className="h-28 shrink-0" aria-hidden>
      <rect width={width} height={height} rx="0.02" fill="#1d2c4d" />
      <path d={[1, 2, 3, 4, 5].map((k) => `M${(width * k) / 6} 0V${height}`).join('') + Array.from({ length: 9 }, (_, k) => `M0 ${(height * (k + 1)) / 10}H${width}`).join('')} stroke="#5b6c93" strokeWidth="0.008" />
      <path d={`M0 ${height / 2}H${width}`} stroke="#8d9cc0" strokeWidth="0.018" />
    </svg>
  );
}

function PriceForm({ start, onSave, busy, error }: { start?: Prices; onSave: (b: unknown) => void; busy: boolean; error: unknown }) {
  const { t } = useI18n();
  const [p, setP] = useState<Prices>(start ?? { base_eur: 2400, pv_tiers: [{ to_kwp: 100, eur_per_kwp: 1200 }], flat_mount_per_kwp: 60, battery_base: 1000, battery_per_kwh: 400, inverter_replacement_base: 400, inverter_replacement_per_kw: 110 });
  const [code, setCode] = useState('');
  const [from, setFrom] = useState('');
  const field = (k: Exclude<keyof Prices, 'pv_tiers'>, label: string, max: number) => <NumberField label={label} unit="€" min={0} max={max} value={p[k]} onChange={(v) => setP({ ...p, [k]: v })} />;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...p, code, valid_from: from, pv_tiers: p.pv_tiers.map((x) => [x.to_kwp, x.eur_per_kwp]) });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <TextField label={t('Bezeichnung', 'Code')} required minLength={3} pattern="[A-Za-z0-9.\-]+" value={code} onChange={(e) => setCode(e.target.value)} placeholder="PL-2027-04" />
        <TextField label={t('Gültig ab', 'Valid from')} type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        {field('base_eur', t('Grundpreis', 'Base price'), 50000)}
        {field('flat_mount_per_kwp', t('Flachdach je kWp', 'Flat roof per kWp'), 2000)}
        {p.pv_tiers.map((x, i) => (
          <NumberField key={x.to_kwp} label={t(`Bis ${x.to_kwp} kWp, je kWp`, `Up to ${x.to_kwp} kWp, per kWp`)} unit="€" min={100} max={5000} value={x.eur_per_kwp} onChange={(v) => setP({ ...p, pv_tiers: p.pv_tiers.map((y, k) => (k === i ? { ...y, eur_per_kwp: v } : y)) })} />
        ))}
        {field('battery_base', t('Speicher Grundpreis', 'Battery base'), 20000)}
        {field('battery_per_kwh', t('Speicher je kWh', 'Battery per kWh'), 3000)}
      </div>
      {!!error && <ErrorNotice error={error} />}
      <Button type="submit" busy={busy}>{t('Preisliste anlegen', 'Create price list')}</Button>
    </form>
  );
}
