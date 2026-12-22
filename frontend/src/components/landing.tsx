'use client';

import { ArrowRight, Check as Tick } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useMemo, useState } from 'react';
import example from '@/lib/example.json';
import { eur, num, pct } from '@/lib/format';
import { sunPosition } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { dateOf, MODULE_COLOR } from '@/lib/scene';
import { DEMO } from '@/lib/session';
import type { BuildingGeometry, Design } from '@/lib/types';
import { DemoLogins } from './demo-logins';
import { Footer, Header } from './shell';
import { LinkButton, Slider } from './ui';

const Scene = dynamic(() => import('./designer/scene'), { ssr: false });
const design = example.design as unknown as Design;
const building = example.building as unknown as BuildingGeometry;
const f = example.figures;
const size = { width: 1.134, height: 1.722 };

export function Landing() {
  const { t, locale } = useI18n();
  const [hour, setHour] = useState(16);
  const sun = useMemo(() => ({ day: 135, hour, on: true }), [hour]);
  const color = useCallback(() => MODULE_COLOR['SP-440B'], []);
  const elevation = Math.round(sunPosition(dateOf(135, hour), design.location.lat, design.location.lon).elevation);
  const steps: [string, string][] = [
    [t('Haus nachbauen', 'Model your building'), t('Grundriss, Dachform, Höhe und Neigung eingeben. Bäume, Nachbarhäuser, Fenster und Schornstein setzen Sie dorthin, wo sie stehen.', 'Enter outline, roof shape, height and pitch. Put trees, neighbours, windows and the chimney where they really are.')],
    [t('Module platzieren', 'Place the modules'), t('Ganze Dachfläche oder einen gezeichneten Bereich belegen, danach jedes Modul einzeln verschieben. Abstände zum Rand prüft der Planer sofort.', 'Fill a whole roof area or one you draw, then move single modules. The planner checks clearances at once.')],
    [t('Verbrauch eintragen', 'Enter your usage'), t('Jahresverbrauch, Speicher, Wärmepumpe und E-Auto. Für Betriebe die Betriebszeiten.', 'Yearly usage, battery, heat pump and electric car. Opening hours for businesses.')],
    [t('Ergebnis lesen', 'Read the result'), t('Ertrag, Autarkie, Preis und Amortisation als Mittelwert mit Spanne, dazu jede Annahme zum Nachlesen.', 'Yield, self-sufficiency, price and payback as an average with a range, with every assumption spelled out.')],
  ];
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main id="inhalt">
        <section className="relative overflow-hidden bg-[#dcedf3]">
          <div className="relative h-[21rem] sm:h-[27rem] lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[64%]">
            <Scene design={design} building={building} size={size} sun={sun} color={color} zoom={false} distance={0.92} focus={0.3} label={t('3D-Modell eines Hauses mit 28 Solarmodulen; der Schatten folgt dem Regler für die Uhrzeit', '3D model of a house with 28 solar modules; the shadow follows the time slider')} />
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[62%] bg-linear-to-r from-paper from-55% to-transparent lg:block" />
          <div className="pointer-events-none relative mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:min-h-[40rem] lg:py-20">
            <div className="pointer-events-auto max-w-xl max-lg:-mt-4">
              <h1 className="text-[2.6rem] leading-[1.03] font-extrabold sm:text-6xl">{t('Ihr Dach in 3D. Ihr Solarstrom auf die Viertelstunde.', 'Your roof in 3D. Your solar power by the quarter-hour.')}</h1>
              <p className="mt-5 max-w-lg text-lg leading-relaxed text-[#2c434b]">
                {t('Bauen Sie Ihr Gebäude nach, setzen Sie Module aufs Dach und sehen Sie, was Baum und Schornstein wirklich kosten. Gerechnet mit zehn Jahren echter Wetterdaten.', 'Model your building, put modules on the roof and see what that tree and chimney really cost you. Calculated with ten years of real weather data.')}
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <LinkButton href="/planer" className="min-h-13 px-6 text-lg">
                  {t('Dach planen', 'Plan your roof')} <ArrowRight className="size-5" aria-hidden />
                </LinkButton>
                <LinkButton href="/quellen" variant="secondary" className="min-h-13 px-6 text-lg">
                  {t('So rechnen wir', 'How we calculate')}
                </LinkButton>
              </div>
              <div className="mt-8 max-w-md rounded-2xl border border-line bg-white p-4">
                <Slider label={t('Uhrzeit am 15. Mai in Bonn', 'Time on 15 May in Bonn')} min={5.5} max={21} step={0.25} value={hour} onChange={setHour} show={`${String(Math.floor(hour)).padStart(2, '0')}:${String((hour % 1) * 60).padStart(2, '0')}, ${elevation > 0 ? t(`Sonne ${elevation}° hoch`, `sun ${elevation}° high`) : t('Sonne unten', 'sun down')}`} />
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
            <h2 className="text-xl font-bold">{t(`Berechnet für dieses Haus: ${num(f.kwp, locale, 1)} kWp mit 10-kWh-Speicher, Haushalt mit 4.500 kWh`, `Calculated for this house: ${num(f.kwp, locale, 1)} kWp with a 10 kWh battery, household using 4,500 kWh`)}</h2>
            <dl className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  [t('Solarstrom im Jahr', 'Solar power per year'), `${num(f.pv_kwh.mean, locale)} kWh`, `${num(f.pv_kwh.low, locale)} – ${num(f.pv_kwh.high, locale)} kWh`],
                  [t('Autarkie', 'Self-sufficiency'), pct(f.autarky.mean, locale), `${pct(f.autarky.low, locale)} – ${pct(f.autarky.high, locale)}`],
                  [t('Vorteil im ersten Jahr', 'Benefit in the first year'), eur(f.first_year_benefit.mean, locale), `${eur(f.first_year_benefit.low, locale)} – ${eur(f.first_year_benefit.high, locale)}`],
                  [t('Amortisation', 'Payback'), t(`${num(f.payback_years.mean!, locale, 1)} Jahre`, `${num(f.payback_years.mean!, locale, 1)} years`), `${num(f.payback_years.low!, locale, 1)} – ${num(f.payback_years.high!, locale, 1)}`],
                ] as const
              ).map(([label, value, range]) => (
                <div key={label}>
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="tabular">
                    <span className="block font-display text-4xl font-bold text-petrol-700">{value}</span>
                    <span className="text-sm text-muted">{range}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="ablauf" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-bold sm:text-4xl">{t('Vier Schritte vom Grundriss zur Amortisation', 'Four steps from outline to payback')}</h2>
          <ol className="mt-9 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, text], i) => (
              <li key={title} className="border-t-3 border-petrol-600 pt-4">
                <span className="tabular font-display text-lg font-bold text-petrol-600">{i + 1}</span>
                <h3 className="mt-1 text-xl font-bold">{title}</h3>
                <p className="mt-2 leading-relaxed text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="bg-petrol-900 text-white">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2">
            <div>
              <h2 className="text-3xl font-bold sm:text-4xl">{t('Nachgeprüft, nicht nur versprochen', 'Verified, not just promised')}</h2>
              <p className="mt-4 max-w-lg text-lg leading-relaxed text-[#d6e6e7]">
                {t('Fünf Prüfungen laufen bei jeder Änderung am Programm. Schlägt eine fehl, wird die Änderung nicht übernommen.', 'Five checks run on every change to the software. If one fails, the change is rejected.')}
              </p>
              <LinkButton href="/quellen" variant="sun" className="mt-6">{t('Rechenweg und Quellen', 'Method and sources')}</LinkButton>
            </div>
            <ul className="grid content-start gap-4 text-[1.05rem]">
              {[
                t('Jahresertrag an zehn Orten höchstens 3 % neben PVGIS, dem Rechner der EU-Kommission', 'Yearly yield at ten sites within 3% of PVGIS, the EU Commission’s calculator'),
                t('Energiebilanz geschlossen: Abweichung unter 0,1 %', 'Energy balance closed: deviation below 0.1%'),
                t('Flächen auf 1 %, Neigung und Ausrichtung auf 1° genau', 'Areas accurate to 1%, pitch and orientation to 1°'),
                t('Sonnenstand und Schatten gegen von Hand gerechnete Fälle', 'Sun position and shadows against cases worked out by hand'),
                t('Wirtschaftlichkeit auf 1 € im Jahr gegen eine unabhängige Rechnung', 'Finances within €1 per year of an independent calculation'),
              ].map((x) => (
                <li key={x} className="flex gap-3 border-b border-white/15 pb-4">
                  <Tick className="mt-1 size-5 shrink-0 text-sun" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {DEMO && (
          <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <h2 className="text-3xl font-bold">{t('Demo mit einem Klick', 'One-click demo')}</h2>
            <p className="mt-2 mb-6 max-w-2xl text-muted">{t('Sehen Sie das System aus vier Blickwinkeln. Demo-Konten können nichts verändern; der Planer rechnet trotzdem ohne Einschränkung.', 'See the system from four points of view. Demo accounts cannot change anything; the planner still calculates without limits.')}</p>
            <DemoLogins />
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
