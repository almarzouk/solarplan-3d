'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactNode } from 'react';
import { yieldColor, yieldGradient, yieldRange } from '@/lib/colors';
import { date, eur, months, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Design, Module, Result, Spread } from '@/lib/types';
import { Lines, StackedBars } from './charts';
import { SunBar } from './designer/sun-bar';
import { useCheck, useConfig, useModuleSize } from './designer/data';
import { useDesigner } from '@/lib/store';
import { Badge, Card, Choice, ErrorNotice, Loading, Notice } from './ui';

const Scene = dynamic(() => import('./designer/scene'), { ssr: false, loading: () => <Loading className="absolute inset-0" /> });
const SOLAR = '#c98500';
const GRID = '#4a63c8';
const STORAGE = '#008f6b';
const LOAD = '#3b5059';

function Figure({ label, value, range, note, big }: { label: string; value: string; range?: string; note?: ReactNode; big?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd>
        <span className={`tabular block font-display font-bold ${big ? 'text-3xl xl:text-[2rem]' : 'text-2xl'}`}>{value}</span>
        {range && <span className="tabular block text-sm text-muted">{range}</span>}
        {note && <span className="block text-sm text-muted">{note}</span>}
      </dd>
    </div>
  );
}

export function ResultView({ design, result: r }: { design: Design; result: Result }) {
  const { t, locale } = useI18n();
  const config = useConfig();
  const { check, error, retry } = useCheck(design, 0);
  const size = useModuleSize(config.data, design.module_type);
  const sun = useDesigner((s) => s.sun);
  const [season, setSeason] = useState<'summer' | 'transition' | 'winter'>('summer');
  const [low, high] = useMemo(() => yieldRange(r.modules), [r.modules]);
  const color = useMemo(() => (m: Module) => yieldColor(r.modules[m.id] ?? low, low, high), [r.modules, low, high]);
  const home = design.segment === 'home';
  const kwh = (v: number, d = 0) => `${num(v, locale, d)} kWh`;
  const between = (s: Spread, f: (v: number) => string) => t(`je nach Wetter und Verbrauch ${f(s.low)} bis ${f(s.high)}`, `${f(s.low)} to ${f(s.high)} depending on weather and usage`);
  const years = (v: number | null) => (v === null ? t('über 20 Jahre', 'over 20 years') : t(`${num(v, locale, 1)} Jahre`, `${num(v, locale, 1)} years`));
  const day = r.typical_days[season];
  const pending = r.tariff.status !== 'in_force' && r.finance_without_tariff;
  const cost = home ? r.cost.total : r.cost.net;
  const seasonName = { summer: t('Sommertag', 'Summer day'), transition: t('Frühling und Herbst', 'Spring and autumn'), winter: t('Wintertag', 'Winter day') };
  const times = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

  return (
    <div className="grid gap-6">
      <Card className="p-6 sm:p-7">
        <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          <Figure big label={t('Solarstrom im Jahr', 'Solar power per year')} value={kwh(r.pv_kwh.mean)} range={t(`${num(r.pv_kwh.low, locale)} bis ${num(r.pv_kwh.high, locale)} je nach Wetterjahr`, `${num(r.pv_kwh.low, locale)} to ${num(r.pv_kwh.high, locale)} depending on the year`)} />
          <Figure big label={t('Autarkie', 'Self-sufficiency')} value={pct(r.autarky.mean, locale)} range={between(r.autarky, (v) => pct(v, locale))} />
          <Figure big label={t('Vorteil im ersten Jahr', 'Benefit in the first year')} value={eur(r.first_year_benefit.mean, locale)} range={`${eur(r.first_year_benefit.low, locale)} ${t('bis', 'to')} ${eur(r.first_year_benefit.high, locale)}`} />
          <Figure big label={t('Amortisation', 'Payback')} value={years(r.payback_years.mean)} range={r.payback_years.low !== null ? `${years(r.payback_years.low)} ${t('bis', 'to')} ${years(r.payback_years.high)}` : undefined} />
        </dl>
        <dl className="mt-6 grid gap-x-8 gap-y-5 border-t border-line pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <Figure label={t('Anlage', 'System')} value={`${num(r.kwp, locale, 2)} kWp`} note={t(`${r.module_count} Module, ${r.inverter.name}`, `${r.module_count} modules, ${num(r.inverter.ac_kw, locale)} kW hybrid inverter`)} />
          <Figure label={t('Eigenverbrauch', 'Self-consumption')} value={pct(r.self_consumption.mean, locale)} note={t(`${kwh(r.self_used_kwh.mean)} selbst genutzt`, `${kwh(r.self_used_kwh.mean)} used on site`)} />
          <Figure label={home ? t('Preis einschließlich Montage', 'Price including installation') : t('Nettopreis einschließlich Montage', 'Net price including installation')} value={eur(cost, locale)} note={design.battery_kwh ? t(`mit Speicher ${num(design.battery_kwh, locale, 1)} kWh`, `with ${num(design.battery_kwh, locale, 1)} kWh battery`) : t('ohne Speicher', 'without battery')} />
          <Figure label={t('Gewinn nach 20 Jahren', 'Gain after 20 years')} value={eur(r.finance.total_gain, locale)} note={r.finance.irr !== null ? t(`Rendite ${pct(r.finance.irr, locale, 1)} im Jahr`, `${pct(r.finance.irr, locale, 1)} return per year`) : undefined} />
        </dl>
      </Card>

      {pending && (
        <Notice tone="warn" title={t('Einspeisevergütung noch nicht gesichert', 'Feed-in payment not yet certain')}>
          {t(
            `Gerechnet mit ${num(r.tariff.ct_per_kwh, locale, 2)} ct/kWh nach „${r.tariff.name}“. Die Auszahlung setzt die Genehmigung der EU-Kommission voraus. Ganz ohne Vergütung: Amortisation ${years(r.finance_without_tariff!.payback_years)}, Gewinn nach 20 Jahren ${eur(r.finance_without_tariff!.total_gain, locale)}.`,
            `Calculated with ${num(r.tariff.ct_per_kwh, locale, 2)} ct/kWh. Payment depends on approval by the EU Commission. Without any payment: payback ${years(r.finance_without_tariff!.payback_years)}, gain after 20 years ${eur(r.finance_without_tariff!.total_gain, locale)}.`,
          )}
        </Notice>
      )}

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 pb-3">
          <div>
            <h2 className="text-xl font-bold">{t('Ertrag jedes Moduls', 'Yield of each module')}</h2>
            <p className="text-sm text-muted">{t(`Verschattung kostet ${pct(r.shading_loss, locale, 1)} des Ertrags. Dunkler heißt mehr Strom.`, `Shading costs ${pct(r.shading_loss, locale, 1)} of the yield. Darker means more power.`)}</p>
          </div>
          <div className="w-56">
            <div className="h-3 rounded" style={{ background: yieldGradient }} aria-hidden />
            <div className="tabular mt-1 flex justify-between text-xs">
              <span>{kwh(low)}</span>
              <span>{kwh(high)}</span>
            </div>
          </div>
        </div>
        <div className="no-print relative h-[30rem]">
          {check ? (
            <>
              <Scene design={design} building={check.building} size={size} sun={sun} color={color} zoom={false} focus={0.18} label={t('3D-Ansicht der Anlage, Module nach Jahresertrag gefärbt', '3D view of the system, modules coloured by yearly yield')} />
              <SunBar lat={design.location.lat} lon={design.location.lon} />
            </>
          ) : error ? (
            <div className="p-5"><ErrorNotice error={error} retry={retry} /></div>
          ) : (
            <Loading className="h-full" />
          )}
        </div>
        <details className="px-5 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-petrol-700">{t('Erträge als Tabelle', 'Yields as a table')}</summary>
          <div className="mt-2 max-h-72 overflow-auto" tabIndex={0} role="region" aria-label={t('Erträge der Module', 'Module yields')}>
            <table className="tabular w-full max-w-lg text-right">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="py-1 text-left">{t('Modul', 'Module')}</th>
                  <th scope="col">{t('Ertrag im Jahr', 'Yield per year')}</th>
                  <th scope="col">{t('Verschattung', 'Shading')}</th>
                </tr>
              </thead>
              <tbody>
                {design.modules.map((m) => (
                  <tr key={m.id} className="border-b border-line/60">
                    <th scope="row" className="py-1 text-left font-medium">{m.id}</th>
                    <td>{kwh(r.modules[m.id] ?? 0)}</td>
                    <td>{pct(r.module_shading[m.id] ?? 0, locale, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <StackedBars
            title={t('Wohin geht Ihr Solarstrom?', 'Where does your solar power go?')}
            note={t(`${kwh(r.export_kwh.mean)} im Jahr gehen ins Netz`, `${kwh(r.export_kwh.mean)} per year go to the grid`)}
            corner={t('Monat (kWh)', 'Month (kWh)')}
            labels={months(locale)}
            format={(v) => num(v, locale)}
            series={[
              { name: t('selbst genutzt', 'used on site'), color: SOLAR, values: r.monthly.self_used },
              { name: t('ins Netz', 'to the grid'), color: GRID, values: r.monthly.export },
            ]}
          />
        </Card>
        <Card>
          <StackedBars
            title={t('Woher kommt Ihr Strom?', 'Where does your electricity come from?')}
            note={t(`${kwh(r.import_kwh.mean)} im Jahr kommen noch aus dem Netz`, `${kwh(r.import_kwh.mean)} per year still come from the grid`)}
            corner={t('Monat (kWh)', 'Month (kWh)')}
            labels={months(locale)}
            format={(v) => num(v, locale)}
            series={[
              { name: t('vom Dach', 'from the roof'), color: SOLAR, values: r.monthly.load.map((l, i) => Math.max(0, l - r.monthly.import[i])) },
              { name: t('aus dem Netz', 'from the grid'), color: GRID, values: r.monthly.import },
            ]}
          />
        </Card>
        <Card>
          <Choice hideLegend legend={t('Tag wählen', 'Choose a day')} value={season} onChange={setSeason} options={(['summer', 'transition', 'winter'] as const).map((v) => ({ value: v, label: seasonName[v] }))} />
          <div className="mt-4">
            <Lines
              title={t('Ein typischer Tag', 'A typical day')}
              note={t('Mittlere Leistung in kW', 'Average power in kW')}
              corner={t('Uhrzeit (kW)', 'Time (kW)')}
              labels={times}
              tableEvery={4}
              tick={(i) => (i % 24 === 0 ? times[i] : i === 95 ? '24:00' : null)}
              format={(v) => num(v, locale, Math.max(...day.pv, ...day.load) > 12 ? 0 : 1)}
              area={t('Solarstrom', 'Solar')}
              series={[
                { name: t('Solarstrom', 'Solar'), color: SOLAR, values: day.pv },
                { name: t('Verbrauch', 'Usage'), color: LOAD, values: day.load },
                ...(design.battery_kwh ? [{ name: t('aus dem Speicher', 'from the battery'), color: STORAGE, values: day.discharge }] : []),
              ]}
            />
          </div>
        </Card>
        <Card>
          <Lines
            title={t('Kosten und Ersparnis über 20 Jahre', 'Cost and savings over 20 years')}
            note={t('Kontostand der Anlage: startet mit dem Preis, unter null ist sie noch nicht bezahlt', 'Running balance: starts with the price, below zero it is not yet paid off')}
            corner={t('Jahr', 'Year')}
            labels={['0', ...r.finance.rows.map((x) => String(x.year))].map((y) => t(`Jahr ${y}`, `Year ${y}`))}
            tick={(i) => (i % 5 === 0 ? String(i) : null)}
            format={(v) => eur(v, locale)}
            series={[{ name: t('Saldo', 'Balance'), color: '#0d666b', values: [-cost, ...r.finance.rows.map((x) => x.cumulative)] }]}
          />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-xl font-bold">{t('Preis', 'Price')}</h2>
          <CostTable result={r} />
        </Card>
        <Card>
          <h2 className="mb-3 text-xl font-bold">{t('Worauf die Rechnung beruht', 'What the calculation is based on')}</h2>
          <Assumptions design={design} r={r} />
        </Card>
      </div>
      <p className="max-w-prose text-sm text-muted">
        {t(
          'Die Werte sind eine sorgfältige Schätzung und keine Zusage. Wetter, Verbrauch und Strompreise der nächsten Jahre kennt niemand genau; deshalb zeigen wir Spannen. Tarif- und Steuerangaben ersetzen keine Beratung.',
          'These figures are a careful estimate, not a promise. Nobody knows future weather, usage and prices exactly, which is why we show ranges. Tariff and tax information does not replace advice.',
        )}
      </p>
    </div>
  );
}

export function CostTable({ result: r }: { result: Pick<Result, 'cost'> }) {
  const { t, locale } = useI18n();
  const names: Record<string, string> = {
    base: t('Planung, Netzanmeldung, Zählerplatz', 'Planning, grid registration, meter cabinet'),
    pv: t('Module, Wechselrichter, Montage', 'Modules, inverter, installation'),
    flat_mount: t('Aufständerung Flachdach', 'Flat-roof mounting'),
    battery: t('Batteriespeicher', 'Battery storage'),
  };
  const c = r.cost;
  return (
    <table className="tabular w-full">
      <tbody>
        {c.lines.map((l) => (
          <tr key={l.key} className="border-b border-line">
            <th scope="row" className="py-2 pr-4 text-left font-medium">{names[l.key] ?? l.key}</th>
            <td className="py-2 text-right">{eur(l.net, locale)}</td>
          </tr>
        ))}
        <tr className="border-b border-line">
          <th scope="row" className="py-2 pr-4 text-left font-medium">
            {t('Umsatzsteuer', 'VAT')} {pct(c.vat_rate, locale)}
            <span className="block text-sm font-normal text-muted">
              {c.vat_basis === 'zero_rate'
                ? t('Nullsteuersatz, § 12 Abs. 3 UStG (bis 30 kWp wird die Voraussetzung vermutet)', 'Zero rate, section 12(3) German VAT Act (presumed up to 30 kWp)')
                : c.vat_basis === 'net_business'
                  ? t('Gewerbe: Nettopreise, der Steuersatz wird im Angebot geprüft', 'Business: net prices, the rate is checked in the quote')
                  : t('Über 30 kWp: Nullsteuersatz nur, wenn die Voraussetzungen im Einzelfall vorliegen', 'Above 30 kWp: zero rate only if the conditions are met in the individual case')}
            </span>
          </th>
          <td className="py-2 text-right align-top">{eur(c.vat, locale)}</td>
        </tr>
        <tr>
          <th scope="row" className="py-3 text-left font-bold">{t('Gesamt', 'Total')}</th>
          <td className="py-3 text-right text-lg font-bold">{eur(c.total, locale)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function Assumptions({ design, r }: { design: Design; r: Result }) {
  const { t, locale } = useI18n();
  const a = r.assumptions;
  const profile = {
    opsd: t('Messwerte aus vier deutschen Haushalten, auf Ihren Verbrauch skaliert', 'Measurements from four German households, scaled to your usage'),
    opening_hours: t('Lastmodell aus Ihren Betriebszeiten', 'Load model from your opening hours'),
    upload: t('Ihr hochgeladener Lastgang', 'Your uploaded meter data'),
  }[a.load_profiles];
  const loss = 1 - Object.values(a.losses).reduce((x, v) => x * (1 - v), 1);
  const tariff = { in_force: t('in Kraft', 'in force'), pending_approval: t('Genehmigung ausstehend', 'approval pending'), unverified: t('ungeprüft', 'unverified') }[r.tariff.status];
  const rows: [string, ReactNode][] = [
    [t('Wetterdaten', 'Weather data'), `${a.weather.source}, ${a.weather.years[0]}–${a.weather.years[1]}, ${num(a.weather.elevation, locale)} m ü. NN`],
    [t('Verbrauch', 'Usage'), profile],
    [t('Berechnung', 'Calculation'), t(`${r.scenarios} Szenarien in Schritten von 15 Minuten, Energiebilanz geschlossen bis auf ${num(r.balance_error * 100, locale, 4)} %`, `${r.scenarios} scenarios in 15-minute steps, energy balance closed to ${num(r.balance_error * 100, locale, 4)} %`)],
    [t('Verluste der Anlage', 'System losses'), t(`${pct(loss, locale, 1)} ohne Verschattung und Wechselrichter; Module altern um ${pct(a.module_degradation, locale, 1)} im Jahr`, `${pct(loss, locale, 1)} without shading and inverter; modules age by ${pct(a.module_degradation, locale, 1)} per year`)],
    ...(a.battery ? [[t('Speicher', 'Battery'), t(`Wirkungsgrad ${pct(a.battery.round_trip, locale)}, nach 20 Jahren noch ${pct(a.battery.capacity_after_20_years, locale)} Kapazität`, `${pct(a.battery.round_trip, locale)} efficiency, ${pct(a.battery.capacity_after_20_years, locale)} capacity left after 20 years`)] as [string, ReactNode]] : []),
    [t('Laufende Kosten', 'Running costs'), t(`${pct(a.maintenance_rate, locale, 1)} des Preises im Jahr, Tausch des Wechselrichters im Jahr ${a.inverter_replacement.year} für ${eur(a.inverter_replacement.eur, locale)}`, `${pct(a.maintenance_rate, locale, 1)} of the price per year, inverter replacement in year ${a.inverter_replacement.year} for ${eur(a.inverter_replacement.eur, locale)}`)],
    [t('Strompreis', 'Electricity price'), t(`${num(a.price_ct, locale, 1)} ct/kWh, ${a.price_increase ? `Anstieg ${pct(a.price_increase, locale, 1)} im Jahr` : 'ohne Preisanstieg'}`, `${num(a.price_ct, locale, 1)} ct/kWh, ${a.price_increase ? `rising ${pct(a.price_increase, locale, 1)} per year` : 'no price rise'}`)],
    [
      t('Einspeisung', 'Feed-in'),
      <>
        {r.tariff.name}: {num(r.tariff.ct_per_kwh, locale, 2)} ct/kWh <Badge tone={r.tariff.status === 'in_force' ? 'ok' : 'warn'}>{tariff}</Badge>{' '}
        <a href={r.tariff.source_url} target="_blank" rel="noreferrer" className="text-petrol-700 underline">{t('Quelle', 'Source')}</a>
        {r.tariff.export_cap !== null && <span className="block">{t(`Einspeisung auf ${pct(r.tariff.export_cap, locale)} der Leistung begrenzt`, `Feed-in limited to ${pct(r.tariff.export_cap, locale)} of the power`)}{!r.tariff.cap_permanent && t(', bis Smart Meter und Steuerbox eingebaut sind', ' until smart meter and control box are installed')}</span>}
      </>,
    ],
    [t('Abstände', 'Clearances'), t(`Rand ${num(a.setback.edge_m, locale, 2)} m, Hindernisse ${num(a.setback.obstacle_m, locale, 2)} m, Brandwand ${num(a.setback.party_wall_m, locale, 2)} m${a.setback.confirmed ? '' : ' (Vorsichtswerte, vor dem Angebot zu prüfen)'}`, `Edge ${num(a.setback.edge_m, locale, 2)} m, obstacles ${num(a.setback.obstacle_m, locale, 2)} m, party wall ${num(a.setback.party_wall_m, locale, 2)} m${a.setback.confirmed ? '' : ' (cautious defaults, to be checked before a quote)'}`)],
    [t('Versionen', 'Versions'), `${t('Rechenkern', 'Engine')} ${a.engine_version}, ${a.price_list}, ${a.tariff}, ${t('Inbetriebnahme', 'commissioning')} ${date(design.commissioning, locale)}`],
  ];
  return (
    <dl className="grid gap-3 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-0.5 sm:grid-cols-[9rem_1fr] sm:gap-3">
          <dt className="font-semibold">{k}</dt>
          <dd className="text-pretty text-muted">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
