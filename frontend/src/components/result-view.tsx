'use client';

import clsx from 'clsx';
import dynamic from 'next/dynamic';
import { useMemo, useState, type ReactNode } from 'react';
import { yieldColor, yieldGradient, yieldRange } from '@/lib/colors';
import { date, eur, months, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Design, Module, Result } from '@/lib/types';
import { GRID, Lines, LOAD, SOLAR, StackedBars, STORAGE } from './charts';
import { SunBar } from './designer/sun-bar';
import { useCheck, useConfig, useModuleSize } from './designer/data';
import { useDesigner } from '@/lib/store';
import { Badge, Choice, ErrorNotice, Loading, Notice } from './ui';

const Scene = dynamic(() => import('./designer/scene'), { ssr: false, loading: () => <Loading className="absolute inset-0" /> });

function Fact({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 border-t border-line py-4">
      <dt className="font-semibold">{label}</dt>
      <dd className="figure-type text-[1.7rem]">{value}</dd>
      {note && <dd className="col-span-2 text-sm text-muted">{note}</dd>}
    </div>
  );
}

function Section({ title, text, aside, tinted, children }: { title: string; text?: ReactNode; aside?: ReactNode; tinted?: boolean; children: ReactNode }) {
  return (
    <section className={clsx(tinted && 'rounded-[2rem] bg-surface px-4 py-8 max-sm:-mx-4 max-sm:rounded-none @3xl:px-10 @3xl:py-11')}>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="max-w-3xl">
          <h2 className="text-3xl font-extrabold @3xl:text-[2.6rem]">{title}</h2>
          {text && <p className="mt-3 max-w-prose text-pretty text-muted @3xl:text-lg">{text}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

const day = (kw: number[]) => kw.reduce((a, v) => a + v, 0) / 4;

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
  const kwh = (v: number, d = 0) => `${num(v, locale, d)}\u00a0kWh`;
  const span = (a: string, b: string) => t(`${a} bis ${b}`, `${a} to ${b}`);
  const years = (v: number | null) => (v === null ? t('über 20 Jahre', 'over 20 years') : t(`${num(v, locale, 1)}\u00a0Jahre`, `${num(v, locale, 1)}\u00a0years`));
  const typical = r.typical_days[season];
  const digits = Math.max(...typical.pv, ...typical.load) > 12 ? 0 : 1;
  const share = 1 - day(typical.import) / Math.max(0.001, day(typical.load));
  const roof = share > 0.995 && share < 1 ? t('über 99 %', 'over 99%') : pct(share, locale);
  const pending = r.tariff.status !== 'in_force' && r.finance_without_tariff;
  const cost = home ? r.cost.total : r.cost.net;
  const seasonName = { summer: t('Sommer', 'Summer'), transition: t('Frühling, Herbst', 'Spring, autumn'), winter: t('Winter', 'Winter') };
  const times = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
  const fromRoof = r.monthly.load.map((l, i) => Math.max(0, l - r.monthly.import[i]));
  const most = Math.max(...r.monthly.load, ...r.monthly.self_used.map((v, i) => v + r.monthly.export[i]));
  const balance = [-cost, ...r.finance.rows.map((x) => x.cumulative)];

  return (
    <div className="@container">
      <div className="grid gap-14 @3xl:gap-20">
        <div className="grid gap-x-12 gap-y-7 @4xl:grid-cols-[21rem_minmax(0,1fr)] @4xl:grid-rows-[auto_1fr] @6xl:grid-cols-[23rem_minmax(0,1fr)]">
          <dl>
            <div>
              <dt className="font-semibold">{t('Solarstrom im Jahr', 'Solar power per year')}</dt>
              <dd className="figure-type mt-3 text-[4rem] whitespace-nowrap @6xl:text-[4.6rem]">
                {num(r.pv_kwh.mean, locale)} <span className="text-3xl tracking-tight">kWh</span>
              </dd>
              <dd className="mt-3 text-muted">{t(`${num(r.pv_kwh.low, locale)} bis ${kwh(r.pv_kwh.high)}, je nach Wetterjahr`, `${num(r.pv_kwh.low, locale)} to ${kwh(r.pv_kwh.high)}, depending on the year`)}</dd>
            </div>
          </dl>
          <dl className="@max-4xl:order-1 @xl:@max-4xl:grid @xl:@max-4xl:grid-cols-2 @xl:@max-4xl:gap-x-10">
            <Fact label={t('Autarkie', 'Self-sufficiency')} value={pct(r.autarky.mean, locale)} note={t(`${pct(r.autarky.low, locale)} bis ${pct(r.autarky.high, locale)}, je nach Wetter und Verbrauch`, `${pct(r.autarky.low, locale)} to ${pct(r.autarky.high, locale)}, depending on weather and usage`)} />
            <Fact label={t('Vorteil im ersten Jahr', 'Benefit in the first year')} value={eur(r.first_year_benefit.mean, locale)} note={span(eur(r.first_year_benefit.low, locale), eur(r.first_year_benefit.high, locale))} />
            <Fact label={t('Amortisation', 'Payback')} value={years(r.payback_years.mean)} note={r.payback_years.low !== null ? span(num(r.payback_years.low, locale, 1), years(r.payback_years.high)) : undefined} />
            <Fact
              label={t('Anlage', 'System')}
              value={`${num(r.kwp, locale, 2)} kWp`}
              note={
                <>
                  {t(`${r.module_count} Module, ${r.inverter.name}`, `${r.module_count} modules, ${num(r.inverter.ac_kw, locale)} kW hybrid inverter`)}
                  {design.battery_kwh ? t(`, Speicher ${num(design.battery_kwh, locale, 1)}\u00a0kWh`, `, ${num(design.battery_kwh, locale, 1)}\u00a0kWh battery`) : t(', ohne Speicher', ', no battery')}
                </>
              }
            />
          </dl>
          <div className="flex min-w-0 flex-col @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
            <div className="no-print relative max-sm:-mx-4 @4xl:grow">
              <div className="relative h-[23rem] overflow-hidden bg-linear-to-b from-[#a4c8ea] via-[#dfeaf0] to-[#a9ba88] sm:rounded-[2rem] @2xl:h-[30rem] @4xl:h-full @4xl:min-h-[34rem]">
                {check ? (
                  <Scene design={design} building={check.building} size={size} sun={sun} color={color} zoom={false} legend inset={{ top: 60, bottom: 24 }} label={t('3D-Ansicht der Anlage, Module nach Jahresertrag gefärbt', '3D view of the system, modules coloured by yearly yield')} />
                ) : error ? (
                  <div className="p-5">
                    <ErrorNotice error={error} retry={retry} />
                  </div>
                ) : (
                  <Loading className="h-full text-ink" />
                )}
                <p className="absolute top-3 left-3 flex items-center gap-2.5 rounded-full bg-white px-4 py-2.5 text-sm leading-none font-semibold shadow-float lg:top-4 lg:left-4">
                  <span className="sr-only">{t('Farbe der Module, Ertrag im Jahr von dunkel nach hell:', 'Colour of the modules, yearly yield from dark to bright:')}</span>
                  {num(low, locale)}
                  <span className="h-2.5 w-24 rounded-full sm:w-32" style={{ background: yieldGradient }} aria-hidden />
                  {kwh(high)}
                </p>
              </div>
              {check && <SunBar lat={design.location.lat} lon={design.location.lon} folded />}
            </div>
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
              <h2 className="text-xl font-bold">{t('Ertrag jedes Moduls', 'Yield of each module')}</h2>
              <p className="text-muted">{t(`Schatten kostet ${pct(r.shading_loss, locale, 1)} des Ertrags. Heller heißt mehr Strom.`, `Shade costs ${pct(r.shading_loss, locale, 1)} of the yield. Brighter means more power.`)}</p>
            </div>
            <details className="mt-2 text-sm">
              <summary className="w-fit font-semibold text-muted hover:text-ink">{t('Erträge als Tabelle', 'Yields as a table')}</summary>
              <div className="mt-3 max-h-72 overflow-auto" tabIndex={0} role="region" aria-label={t('Erträge der Module', 'Module yields')}>
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-ink">
                      <th scope="col" className="py-1.5 text-left">
                        {t('Modul', 'Module')}
                      </th>
                      <th scope="col">{t('Ertrag im Jahr', 'Yield per year')}</th>
                      <th scope="col">{t('Schatten', 'Shade')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {design.modules.map((m) => (
                      <tr key={m.id} className="border-b border-line">
                        <th scope="row" className="py-1.5 text-left font-medium">
                          {m.id}
                        </th>
                        <td>{kwh(r.modules[m.id] ?? 0)}</td>
                        <td>{pct(r.module_shading[m.id] ?? 0, locale, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>

        {pending && (
          <Notice tone="warn" title={t('Einspeisevergütung noch nicht gesichert', 'Feed-in payment not yet certain')}>
            {t(
              `Gerechnet mit ${num(r.tariff.ct_per_kwh, locale, 2)} ct/kWh nach „${r.tariff.name}“. Die Auszahlung setzt die Genehmigung der EU-Kommission voraus. Ganz ohne Vergütung: Amortisation ${years(r.finance_without_tariff!.payback_years)}, Gewinn nach 20 Jahren ${eur(r.finance_without_tariff!.total_gain, locale)}.`,
              `Calculated with ${num(r.tariff.ct_per_kwh, locale, 2)} ct/kWh. Payment depends on approval by the EU Commission. Without any payment: payback ${years(r.finance_without_tariff!.payback_years)}, gain after 20 years ${eur(r.finance_without_tariff!.total_gain, locale)}.`,
            )}
          </Notice>
        )}

        <Section
          tinted
          title={
            {
              summer: t(`Im Sommer kommen ${roof} Ihres Stroms vom Dach`, `In summer ${roof} of your electricity comes from the roof`),
              transition: t(`Im Frühling und Herbst kommen ${roof} Ihres Stroms vom Dach`, `In spring and autumn ${roof} of your electricity comes from the roof`),
              winter: t(`Im Winter kommen ${roof} Ihres Stroms vom Dach`, `In winter ${roof} of your electricity comes from the roof`),
            }[season]
          }
          text={
            design.battery_kwh
              ? t('Wo Gelb über der dunklen Linie liegt, lädt der Überschuss den Speicher und geht danach ins Netz.', 'Where yellow lies above the dark line, the surplus charges the battery and then goes to the grid.')
              : t('Wo Gelb über der dunklen Linie liegt, geht der Überschuss ins Netz.', 'Where yellow lies above the dark line, the surplus goes to the grid.')
          }
          aside={
            <div className="w-full max-w-md">
              <Choice hideLegend legend={t('Jahreszeit', 'Season')} value={season} onChange={setSeason} options={(['summer', 'transition', 'winter'] as const).map((v) => ({ value: v, label: seasonName[v] }))} />
            </div>
          }
        >
          <div className="mt-8">
            <Lines
              hideTitle
              height={340}
              title={t(`Ein typischer Tag, ${seasonName[season]}`, `A typical day, ${seasonName[season]}`)}
              note={t('Mittlere Leistung in Kilowatt', 'Average power in kilowatts')}
              corner={t('Uhrzeit (kW)', 'Time (kW)')}
              unit="kW"
              labels={times}
              every={4}
              tick={(i) => (i % 12 === 0 && i ? String(i / 4) : i === 95 ? '24' : null)}
              format={(v) => num(v, locale, digits)}
              series={[
                { name: t('Solarstrom', 'Solar'), ...SOLAR, values: typical.pv, sum: kwh(day(typical.pv), 1) },
                { name: t('Verbrauch', 'Usage'), ...LOAD, values: typical.load, sum: kwh(day(typical.load), 1) },
                ...(design.battery_kwh ? [{ name: t('aus dem Speicher', 'from the battery'), ...STORAGE, values: typical.discharge, sum: kwh(day(typical.discharge), 1) }] : []),
              ]}
            />
          </div>
        </Section>

        <Section title={t(`Übers Jahr kaufen Sie noch ${kwh(r.import_kwh.mean)} Strom`, `Over the year you still buy ${kwh(r.import_kwh.mean)}`)}>
          <div className="mt-9 grid gap-x-12 gap-y-12 @3xl:grid-cols-2">
            <StackedBars
              title={t('Woher kommt Ihr Strom?', 'Where does your electricity come from?')}
              note={t(`${kwh(r.load_kwh.mean)} Verbrauch, davon ${pct(r.autarky.mean, locale)} vom Dach`, `${kwh(r.load_kwh.mean)} used, ${pct(r.autarky.mean, locale)} of it from the roof`)}
              corner={t('Monat (kWh)', 'Month (kWh)')}
              unit="kWh"
              max={most}
              labels={months(locale)}
              format={(v) => num(v, locale)}
              series={[
                { name: t('vom Dach', 'from the roof'), ...SOLAR, values: fromRoof },
                { name: t('aus dem Netz', 'from the grid'), ...GRID, values: r.monthly.import },
              ]}
            />
            <StackedBars
              title={t('Wohin geht Ihr Solarstrom?', 'Where does your solar power go?')}
              note={t(`${kwh(r.self_used_kwh.mean)} nutzen Sie selbst, das sind ${pct(r.self_consumption.mean, locale)} Eigenverbrauch`, `You use ${kwh(r.self_used_kwh.mean)} yourself, a self-consumption of ${pct(r.self_consumption.mean, locale)}`)}
              corner={t('Monat (kWh)', 'Month (kWh)')}
              unit="kWh"
              max={most}
              labels={months(locale)}
              format={(v) => num(v, locale)}
              series={[
                { name: t('selbst genutzt', 'used on site'), ...SOLAR, values: r.monthly.self_used },
                { name: t('ins Netz', 'to the grid'), ...GRID, values: r.monthly.export },
              ]}
            />
          </div>
        </Section>

        <Section
          title={r.payback_years.mean === null ? t('In 20 Jahren bezahlt sich die Anlage nicht ganz', 'The system does not quite pay for itself in 20 years') : t(`Nach ${years(r.payback_years.mean).replace('Jahre', 'Jahren')} ist die Anlage bezahlt`, `The system is paid off after ${years(r.payback_years.mean)}`)}
        >
          <div className="mt-9 grid gap-x-14 gap-y-12 @4xl:grid-cols-[minmax(0,1fr)_24rem]">
            <Lines
              split
              height={360}
              title={t('Kosten und Ersparnis über 20 Jahre', 'Cost and savings over 20 years')}
              note={t('Startet mit dem Preis. Unter null ist die Anlage noch nicht bezahlt.', 'Starts with the price. Below zero the system is not yet paid off.')}
              corner={t('Jahr', 'Year')}
              labels={balance.map((_, i) => t(`Jahr ${i}`, `Year ${i}`))}
              tick={(i) => (i % 5 === 0 ? (i ? String(i) : t('Jahr 0', 'Year 0')) : null)}
              format={(v) => eur(v, locale)}
              marks={[
                { index: 0, text: eur(balance[0], locale) },
                { index: balance.length - 1, text: `${balance[balance.length - 1] > 0 ? '+' : ''}${eur(balance[balance.length - 1], locale)}` },
              ]}
              series={[{ name: t('Saldo', 'Balance'), ...LOAD, values: balance }]}
            />
            <div className="grid content-start gap-8">
              <div>
                <h3 className="mb-2 text-xl font-bold">{home ? t('Preis einschließlich Montage', 'Price including installation') : t('Nettopreis einschließlich Montage', 'Net price including installation')}</h3>
                <CostTable result={r} />
              </div>
              <p className="text-muted">
                {t(`Gewinn nach 20 Jahren: ${eur(r.finance.total_gain, locale)}`, `Gain after 20 years: ${eur(r.finance.total_gain, locale)}`)}
                {r.finance.irr !== null && t(`, eine Rendite von ${pct(r.finance.irr, locale, 1)} im Jahr`, `, a return of ${pct(r.finance.irr, locale, 1)} per year`)}.
              </p>
            </div>
          </div>
        </Section>

        <Section title={t('Worauf die Rechnung beruht', 'What the calculation is based on')}>
          <Assumptions design={design} r={r} />
          <p className="mt-8 max-w-prose text-sm text-pretty text-muted">
            {t(
              'Die Werte sind eine sorgfältige Schätzung und keine Zusage. Wetter, Verbrauch und Strompreise der nächsten Jahre kennt niemand genau; deshalb zeigen wir Spannen. Tarif- und Steuerangaben ersetzen keine Beratung.',
              'These figures are a careful estimate, not a promise. Nobody knows future weather, usage and prices exactly, which is why we show ranges. Tariff and tax information does not replace advice.',
            )}
          </p>
        </Section>
      </div>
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
    <table className="w-full">
      <tbody>
        {c.lines.map((l) => (
          <tr key={l.key} className="border-b border-line">
            <th scope="row" className="py-3 pr-4 text-left font-medium">{names[l.key] ?? l.key}</th>
            <td className="py-3 text-right align-top">{eur(l.net, locale)}</td>
          </tr>
        ))}
        <tr className="border-b border-line">
          <th scope="row" className="py-3 pr-4 text-left font-medium">
            {t('Umsatzsteuer', 'VAT')} {pct(c.vat_rate, locale)}
            <span className="block text-sm font-normal text-muted">
              {c.vat_basis === 'zero_rate'
                ? t('Nullsteuersatz, § 12 Abs. 3 UStG (bis 30 kWp wird die Voraussetzung vermutet)', 'Zero rate, section 12(3) German VAT Act (presumed up to 30 kWp)')
                : c.vat_basis === 'net_business'
                  ? t('Gewerbe: Nettopreise, der Steuersatz wird im Angebot geprüft', 'Business: net prices, the rate is checked in the quote')
                  : t('Über 30 kWp: Nullsteuersatz nur, wenn die Voraussetzungen im Einzelfall vorliegen', 'Above 30 kWp: zero rate only if the conditions are met in the individual case')}
            </span>
          </th>
          <td className="py-3 text-right align-top">{eur(c.vat, locale)}</td>
        </tr>
        <tr>
          <th scope="row" className="pt-4 text-left align-baseline text-lg font-bold">{t('Gesamt', 'Total')}</th>
          <td className="figure-type pt-4 text-right align-baseline text-3xl">{eur(c.total, locale)}</td>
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
        <a href={r.tariff.source_url} target="_blank" rel="noreferrer" className="link">{t('Quelle', 'Source')}</a>
        {r.tariff.export_cap !== null && <span className="block">{t(`Einspeisung auf ${pct(r.tariff.export_cap, locale)} der Leistung begrenzt`, `Feed-in limited to ${pct(r.tariff.export_cap, locale)} of the power`)}{!r.tariff.cap_permanent && t(', bis Smart Meter und Steuerbox eingebaut sind', ' until smart meter and control box are installed')}</span>}
      </>,
    ],
    [t('Abstände', 'Clearances'), t(`Rand ${num(a.setback.edge_m, locale, 2)} m, Hindernisse ${num(a.setback.obstacle_m, locale, 2)} m, Brandwand ${num(a.setback.party_wall_m, locale, 2)} m${a.setback.confirmed ? '' : ' (Vorsichtswerte, vor dem Angebot zu prüfen)'}`, `Edge ${num(a.setback.edge_m, locale, 2)} m, obstacles ${num(a.setback.obstacle_m, locale, 2)} m, party wall ${num(a.setback.party_wall_m, locale, 2)} m${a.setback.confirmed ? '' : ' (cautious defaults, to be checked before a quote)'}`)],
    [t('Versionen', 'Versions'), `${t('Rechenkern', 'Engine')} ${a.engine_version}, ${a.price_list}, ${a.tariff}, ${t('Inbetriebnahme', 'commissioning')} ${date(design.commissioning, locale)}`],
  ];
  return (
    <dl className="mt-7 grid gap-x-14 border-b border-line @3xl:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="grid content-start gap-1 border-t border-line py-4 @lg:grid-cols-[9.5rem_1fr] @lg:gap-4">
          <dt className="font-semibold">{k}</dt>
          <dd className="text-pretty text-muted">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
