'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { FileText, MapPin, Phone, Plus, Trash2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Badge, Button, buttonClass, Card, Check, ErrorNotice, Loading, Notice, PageHead, RoofPlan, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { daysUntil, methodText, statusText, statusTone, type Job, type JobSummary } from '@/lib/orders';
import type { User } from '@/lib/types';

const tel = (p: string) => `tel:${p.replace(/[^+\d]/g, '')}`;
const map = (a: string) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(a)}`;

function useSpan() {
  const { locale } = useI18n();
  return (j: JobSummary) => (j.starts_on === j.ends_on ? date(j.starts_on, locale) : `${date(j.starts_on, locale)} – ${date(j.ends_on, locale)}`);
}

function useWhen() {
  const { t } = useI18n();
  return (j: JobSummary) => {
    const n = daysUntil(j.starts_on);
    if (n > 1) return t(`in ${n} Tagen`, `in ${n} days`);
    if (n === 1) return t('morgen', 'tomorrow');
    if (n === 0) return t('heute', 'today');
    return daysUntil(j.ends_on) >= 0 ? t('läuft gerade', 'under way') : t('Protokoll fehlt noch', 'protocol still missing');
  };
}

export function JobList() {
  const { t, locale } = useI18n();
  const span = useSpan();
  const when = useWhen();
  const q = useQuery({ queryKey: ['jobs'], queryFn: () => api<JobSummary[]>('/jobs') });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const open = q.data.filter((j) => j.status === 'scheduled').reverse();
  const done = q.data.filter((j) => j.status !== 'scheduled');
  const part = (j: JobSummary, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { ...o, timeZone: 'UTC' }).format(new Date(j.starts_on));
  const list = (items: JobSummary[], upcoming?: boolean) => (
    <ul className="grid gap-3">
      {items.map((j, i) => {
        const next = upcoming && i === 0;
        return (
          <li key={j.id}>
            <Link href={`/team/termine/${j.id}`} className={clsx('grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-4 rounded-3xl p-4 transition-colors sm:grid-cols-[5.5rem_minmax(0,1fr)_8rem] sm:gap-x-6 sm:p-5', next ? 'bg-sun hover:bg-sun-deep' : 'bg-surface hover:bg-surface-2')}>
              <span className="grid justify-items-center gap-0.5 self-start rounded-2xl bg-white py-3 text-center text-sm leading-tight font-semibold">
                <span>{part(j, { weekday: 'short' })}</span>
                <span className="figure-type text-3xl">{part(j, { day: 'numeric' })}</span>
                <span>{part(j, { month: 'short' })}</span>
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xl leading-tight font-bold">{j.customer}</span>
                  <Badge tone={upcoming ? (next ? 'active' : 'neutral') : statusTone(j.status)}>{upcoming ? when(j) : statusText(j.status, t)}</Badge>
                  {upcoming && <span className="sr-only">{statusText(j.status, t)}</span>}
                </span>
                <span className="mt-1 block">{j.address}</span>
                <span className={clsx('mt-2 block text-sm', !next && 'text-muted')}>
                  {j.starts_on !== j.ends_on && `${span(j)}, `}
                  {j.module_count} {t('Module', 'modules')}, {num(j.kwp, locale, 1)} kWp, <span className="whitespace-nowrap">{j.code}</span>
                </span>
              </span>
              <RoofPlan job={j.id} className="h-24 w-32 rounded-2xl p-2.5 max-sm:hidden" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="grid max-w-4xl gap-12">
      <section>
        <h2 className="mb-4 text-2xl font-bold">{t('Anstehend', 'Upcoming')}</h2>
        {open.length ? list(open, true) : <Card className="p-6 text-muted">{t('Für Sie ist gerade kein Termin eingetragen.', 'No appointment is scheduled for you right now.')}</Card>}
      </section>
      {done.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl font-bold">{t('Abgeschlossen', 'Completed')}</h2>
          {list(done)}
        </section>
      )}
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-6 border-b border-line py-3">
    <dt className="text-muted">{label}</dt>
    <dd className="text-right font-semibold">{children}</dd>
  </div>
);

export function JobDetail({ id, user }: { id: string; user: User }) {
  const { t, locale } = useI18n();
  const span = useSpan();
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api<Job>(`/jobs/${id}`) });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const j = q.data;
  return (
    <>
      <PageHead back={['/team', t('Meine Termine', 'My appointments')]} title={j.customer} badge={<Badge tone={statusTone(j.status)}>{statusText(j.status, t)}</Badge>} text={<>{j.address}<br />{span(j)}, {j.code}</>}>
        <a href={tel(j.phone)} className={buttonClass()}>
          <Phone className="size-4.5" aria-hidden /> {t('Anrufen', 'Call')}
        </a>
        <a href={map(j.address)} target="_blank" rel="noreferrer" className={buttonClass('secondary')}>
          <MapPin className="size-4.5" aria-hidden /> {t('Karte', 'Map')}
        </a>
      </PageHead>
      {j.site_note && (
        <div className="mb-6 flex gap-4 rounded-3xl bg-sun p-5">
          <TriangleAlert className="mt-0.5 size-6 shrink-0" aria-hidden />
          <p className="text-lg leading-snug">
            <span className="font-bold">{t('Hinweis der Planung', 'Note from the planner')}</span>
            <br />
            {j.site_note}
          </p>
        </div>
      )}
      <section className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <RoofPlan job={j.id} alt={t(`Dachplan von oben mit ${j.module_count} Modulen, Norden ist oben`, `Roof plan from above with ${j.module_count} modules, north is up`)} className="aspect-[4/3] w-full rounded-3xl p-5 sm:p-8" />
        <div>
          <h2 className="mb-2 text-2xl font-bold">{t('Was wird gebaut', 'What to build')}</h2>
          <dl>
            <Fact label={t('Module', 'Modules')}>{j.module_count} × {j.module.name}</Fact>
            <Fact label={t('Wechselrichter', 'Inverter')}>{j.inverter}</Fact>
            <Fact label={t('Speicher', 'Battery')}>{j.battery_kwh ? `${num(j.battery_kwh, locale, 1)} kWh` : t('keiner', 'none')}</Fact>
            <Fact label={t('Verteilung', 'Distribution')}>{j.faces.map((f) => `${f.face}: ${f.modules}${f.tilt ? ` (${num(f.tilt, locale)}°)` : ''}`).join(', ')}</Fact>
            <Fact label={t('Abstand zum Rand', 'Distance to the edge')}>{num(j.setback.edge_m, locale, 2)} m</Fact>
            <Fact label={t('Abstand zur Brandwand', 'Distance to the party wall')}>{num(j.setback.party_wall_m, locale, 2)} m</Fact>
            {j.measured && <Fact label={t('Aufmaß', 'Measurement')}>{methodText(j.measured.method, t)}, {date(j.measured.at, locale)}{j.measured.note && `. ${j.measured.note}`}</Fact>}
          </dl>
        </div>
      </section>
      <div className="mt-10 max-w-4xl">
        {j.protocol ? (
          <Card className="p-5 sm:p-7">
            <h2 className="mb-2 text-2xl font-bold">{t(`In Betrieb seit ${date(j.protocol.commissioned_on, locale)}`, `Running since ${date(j.protocol.commissioned_on, locale)}`)}</h2>
            <p className="mb-5">{t(`Abgenommen von ${j.protocol.signed_by}. Das Protokoll ist abgeschlossen und lässt sich nicht mehr ändern.`, `Accepted by ${j.protocol.signed_by}. The protocol is complete and can no longer be changed.`)}</p>
            <a href={`/api/v1/jobs/${j.id}/protocol.pdf`} target="_blank" rel="noreferrer" className={buttonClass('secondary')}>
              <FileText className="size-4" aria-hidden /> {t('Protokoll (PDF)', 'Protocol (PDF, German)')}
            </a>
          </Card>
        ) : (
          <ProtocolForm j={j} demo={user.is_demo} />
        )}
      </div>
    </>
  );
}

const CHECKS = ['connectors', 'earthing', 'rcd', 'labels', 'grid_code', 'instructed'] as const;
interface Row {
  modules: string;
  voc: string;
  isc: string;
  insulation: string;
  polarity: boolean;
}
interface Draft {
  day: string;
  rows: Row[];
  checks: string[];
  inverter_serial: string;
  meter_number: string;
  meter_reading: string;
  remarks: string;
  signed_by: string;
}
const row = (modules: string): Row => ({ modules, voc: '', isc: '', insulation: '', polarity: false });
const value = (s: string) => Number(s.replace(',', '.'));

/** Kept in this browser tab until it is sent, so a lost connection in the cellar loses nothing. */
function ProtocolForm({ j, demo }: { j: Job; demo: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const key = `sp-protocol-${j.id}`;
  const [d, setD] = useState<Draft>(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) return JSON.parse(saved) as Draft;
    } catch {}
    return { day: j.today, rows: [row(String(j.module_count))], checks: [], inverter_serial: '', meter_number: '', meter_reading: '', remarks: '', signed_by: '' };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(d));
    } catch {}
  }, [key, d]);
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const patchRow = (i: number, p: Partial<Row>) => patch({ rows: d.rows.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  if (j.today < j.starts_on)
    return <Notice title={t('Inbetriebnahmeprotokoll', 'Commissioning protocol')}>{t('Das Protokoll öffnet sich am ersten Montagetag.', 'The protocol opens on the first day of the installation.')}</Notice>;
  const texts: Record<(typeof CHECKS)[number], string> = {
    connectors: t('Steckverbinder und Leitungen auf der Gleichstromseite geprüft', 'Connectors and cables on the DC side checked'),
    earthing: t('Erdung und Potenzialausgleich angeschlossen', 'Earthing and bonding connected'),
    rcd: t('Fehlerstromschutz und Leitungsschutz ausgelöst und in Ordnung', 'Residual-current and circuit breakers tested'),
    labels: t('Hausanschluss, Verteiler und Wechselrichter gekennzeichnet', 'Service panel, distribution board and inverter labelled'),
    grid_code: t('Netz- und Anlagenschutz nach VDE-AR-N 4105 eingestellt', 'Grid protection set to VDE-AR-N 4105'),
    instructed: t('Betreiber in Bedienung und Abschaltung eingewiesen', 'Operator shown how to run and shut down the system'),
  };
  const total = d.rows.reduce((n, r) => n + (Number(r.modules) || 0), 0);
  const ready = d.checks.length === CHECKS.length && d.rows.every((r) => r.polarity) && total === j.module_count;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        commissioned_on: d.day,
        strings: d.rows.map((r, i) => ({ name: `String ${i + 1}`, modules: Number(r.modules), voc: value(r.voc), isc: value(r.isc), insulation: value(r.insulation), polarity_ok: r.polarity })),
        ...Object.fromEntries(CHECKS.map((c) => [c, d.checks.includes(c)])),
        inverter_serial: d.inverter_serial,
        meter_number: d.meter_number,
        meter_reading: value(d.meter_reading),
        remarks: d.remarks,
        signed_by: d.signed_by,
      };
      qc.setQueryData(['job', j.id], await api<Job>(`/jobs/${j.id}/protocol`, { body }));
      sessionStorage.removeItem(key);
      await qc.invalidateQueries({ queryKey: ['jobs'] });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const decimal = { inputMode: 'decimal' as const, pattern: '[0-9]+([.,][0-9]+)?', title: t('Eine Zahl, zum Beispiel 13,7', 'A number, for example 13.7'), required: true };
  return (
    <Card className="p-5 sm:p-7">
      <h2 className="mb-1.5 text-2xl font-bold">{t('Inbetriebnahmeprotokoll', 'Commissioning protocol')}</h2>
      <p className="mb-6 max-w-prose text-muted">{t('Alle Werte und Prüfungen sind Pflicht. Nach dem Abschließen lässt sich nichts mehr ändern.', 'All readings and checks are required. Nothing can be changed after completion.')}</p>
      <form onSubmit={submit} className="grid gap-8">
        <div className="max-w-xs">
          <TextField label={t('Tag der Inbetriebnahme', 'Commissioning day')} type="date" required min={j.starts_on} max={j.today} value={d.day} onChange={(e) => patch({ day: e.target.value })} />
        </div>
        <div className="grid gap-3">
          {d.rows.map((r, i) => (
            <fieldset key={i} className="rounded-2xl bg-white p-4 sm:p-5">
              <legend className="float-left mb-3 w-full text-lg font-bold">String {i + 1}</legend>
              <div className="clear-both grid grid-cols-2 gap-3 sm:grid-cols-4">
                <TextField label={t('Module', 'Modules')} inputMode="numeric" pattern="[0-9]+" required value={r.modules} onChange={(e) => patchRow(i, { modules: e.target.value })} />
                <TextField label={t('Leerlauf (V)', 'Open circuit (V)')} {...decimal} value={r.voc} onChange={(e) => patchRow(i, { voc: e.target.value })} />
                <TextField label={t('Kurzschluss (A)', 'Short circuit (A)')} {...decimal} value={r.isc} onChange={(e) => patchRow(i, { isc: e.target.value })} />
                <TextField label={t('Isolation (MΩ)', 'Insulation (MΩ)')} {...decimal} value={r.insulation} onChange={(e) => patchRow(i, { insulation: e.target.value })} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <Check checked={r.polarity} onChange={(v) => patchRow(i, { polarity: v })} label={t('Polung richtig', 'Polarity correct')} />
                {d.rows.length > 1 && (
                  <Button variant="ghost" small onClick={() => patch({ rows: d.rows.filter((_, k) => k !== i) })}><Trash2 className="size-4" aria-hidden /> {t(`String ${i + 1} entfernen`, `Remove string ${i + 1}`)}</Button>
                )}
              </div>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="secondary" disabled={d.rows.length >= 24} onClick={() => patch({ rows: [...d.rows, row(String(Math.max(0, j.module_count - total)))] })}><Plus className="size-4" aria-hidden /> {t('String hinzufügen', 'Add a string')}</Button>
            <p className={total === j.module_count ? 'text-sm text-muted' : 'text-sm font-semibold text-danger'}>{t(`${total} von ${j.module_count} Modulen zugeordnet`, `${total} of ${j.module_count} modules assigned`)}</p>
          </div>
        </div>
        <fieldset>
          <legend className="mb-3 text-lg font-bold">{t('Prüfungen', 'Checks')}</legend>
          <div className="divide-y divide-line rounded-2xl bg-white px-4 sm:px-5">
            {CHECKS.map((c) => (
              <Check key={c} label={texts[c]} checked={d.checks.includes(c)} onChange={(v) => patch({ checks: v ? [...d.checks, c] : d.checks.filter((x) => x !== c) })} />
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={t('Seriennummer Wechselrichter', 'Inverter serial number')} required minLength={3} maxLength={40} value={d.inverter_serial} onChange={(e) => patch({ inverter_serial: e.target.value })} />
          <TextField label={t('Zählernummer', 'Meter number')} required minLength={3} maxLength={40} value={d.meter_number} onChange={(e) => patch({ meter_number: e.target.value })} />
          <TextField label={t('Zählerstand (kWh)', 'Meter reading (kWh)')} {...decimal} value={d.meter_reading} onChange={(e) => patch({ meter_reading: e.target.value })} />
        </div>
        <TextAreaField label={t('Bemerkungen (freiwillig)', 'Remarks (optional)')} maxLength={1000} value={d.remarks} onChange={(e) => patch({ remarks: e.target.value })} />
        <TextField label={t('Abgenommen von (Name der Kundin oder des Kunden)', 'Accepted by (name of the customer)')} required minLength={2} maxLength={120} value={d.signed_by} onChange={(e) => patch({ signed_by: e.target.value })} />
        {!!error && <ErrorNotice error={error} />}
        {demo && <Notice>{t('Demo-Konto: Sie können das Protokoll ausfüllen, aber nicht abschließen.', 'Demo account: you can fill in the protocol but not complete it.')}</Notice>}
        <Button type="submit" busy={busy} disabled={demo || !ready} className="w-full sm:w-auto sm:justify-self-start">{t('Protokoll abschließen', 'Complete the protocol')}</Button>
        {!ready && !demo && <p className="-mt-4 text-sm text-muted">{t('Es fehlen noch Prüfungen, die Polung oder Module.', 'Checks, polarity or modules are still missing.')}</p>}
      </form>
    </Card>
  );
}
