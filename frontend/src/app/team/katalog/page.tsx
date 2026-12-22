'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, Card, Dialog, ErrorNotice, Loading, NumberField, Table, td, TextField } from '@/components/ui';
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
interface Catalog {
  items: { code: string; kind: 'module' | 'inverter' | 'battery'; name: string; is_active: boolean; data: Record<string, number> }[];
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
  const kinds = { module: t('Module', 'Modules'), inverter: t('Wechselrichter', 'Inverters'), battery: t('Speicher', 'Batteries') };
  return (
    <div className="grid gap-10">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-3xl font-bold">{t('Katalog und Preise', 'Catalogue and prices')}</h1>
          {admin && <Button onClick={() => setOpen(true)}>{t('Neue Preisliste', 'New price list')}</Button>}
        </div>
        <p className="mb-4 max-w-prose text-muted">{t('Preislisten werden nie geändert. Eine neue Liste löst die alte ab ihrem Datum ab; alte Ergebnisse behalten ihre Preise.', 'Price lists are never edited. A new list replaces the old one from its date; earlier results keep their prices.')}</p>
        <Card className="p-0">
          <Table label={t('Preislisten', 'Price lists')} head={[t('Liste', 'List'), t('Gültig ab', 'Valid from'), t('Grundpreis', 'Base'), t('Anlage je kWp', 'System per kWp'), t('Speicher', 'Battery')]}>
            {q.data.price_lists.map((p) => (
              <tr key={p.code}>
                <td className={`${td} font-semibold`}>{p.code}</td>
                <td className={td}>{date(p.valid_from, locale)}</td>
                <td className={`${td} tabular`}>{eur(p.data.base_eur, locale)}</td>
                <td className={`${td} tabular`}>
                  {p.data.pv_tiers.map((x) => (
                    <span key={x.to_kwp} className="block">{t('bis', 'up to')} {num(x.to_kwp, locale)} kWp: {eur(x.eur_per_kwp, locale)}</span>
                  ))}
                </td>
                <td className={`${td} tabular`}>{eur(p.data.battery_base, locale)} + {eur(p.data.battery_per_kwh, locale)}/kWh</td>
              </tr>
            ))}
          </Table>
        </Card>
      </section>
      {!!error && !open && <ErrorNotice error={error} />}
      {(['module', 'inverter', 'battery'] as const).map((kind) => (
        <section key={kind}>
          <h2 className="mb-3 text-xl font-bold">{kinds[kind]}</h2>
          <Card className="p-0">
            <Table label={kinds[kind]} head={[t('Artikel', 'Item'), t('Kennung', 'Code'), t('Daten', 'Data'), t('Status', 'Status'), '']}>
              {q.data.items
                .filter((i) => i.kind === kind)
                .map((i) => (
                  <tr key={i.code}>
                    <td className={`${td} font-semibold`}>{i.name}</td>
                    <td className={td}>{i.code}</td>
                    <td className={`${td} tabular`}>{kind === 'module' ? `${i.data.watt_peak} Wp, ${num(i.data.width, locale, 3)} × ${num(i.data.height, locale, 3)} m` : kind === 'inverter' ? `${i.data.ac_kw} kW` : `${num(i.data.capacity_kwh, locale, 1)} kWh`}</td>
                    <td className={td}>{i.is_active ? <Badge tone="ok">{t('aktiv', 'active')}</Badge> : <Badge>{t('aus', 'off')}</Badge>}</td>
                    <td className={`${td} text-right`}>{admin && <Button small variant="secondary" disabled={busy} aria-label={`${i.name}: ${i.is_active ? t('Abschalten', 'Turn off') : t('Aktivieren', 'Activate')}`} onClick={() => void save(`/admin/catalog/${i.code}`, 'PATCH', { is_active: !i.is_active })}>{i.is_active ? t('Abschalten', 'Turn off') : t('Aktivieren', 'Activate')}</Button>}</td>
                  </tr>
                ))}
            </Table>
          </Card>
        </section>
      ))}
      <Dialog title={t('Neue Preisliste', 'New price list')} open={open} onClose={() => setOpen(false)}>
        <PriceForm start={q.data.price_lists[0]?.data} busy={busy} error={error} onSave={async (b) => (await save('/admin/price-lists', 'POST', b)) && setOpen(false)} />
      </Dialog>
    </div>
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
