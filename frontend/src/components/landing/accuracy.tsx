'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { num } from '@/lib/format';
import { compass } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { pvgis } from './example';

const LIMIT = 3;
const all = pvgis.sites.flatMap((s) => s.percent.map((v, i) => ({ v, site: s.name, year: pvgis.years[i] })));
const worst = all.reduce((a, b) => (Math.abs(b.v) > Math.abs(a.v) ? b : a));

/** Thirty comparisons with PVGIS as dots inside the allowed band. */
export function Deviation({ className }: { className?: string }) {
  const { t, locale } = useI18n();
  const percent = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), locale, 1)} %`;
  return (
    <figure className={clsx('self-start rounded-3xl bg-surface', className)} role="group" aria-label={t('Abweichung vom PVGIS-Jahresertrag', 'Deviation from the PVGIS yearly yield')}>
      <ul className="grid gap-1">
        {pvgis.sites.map((s) => (
          <li key={s.name} className="grid grid-cols-[6.75rem_1fr] items-center gap-3 sm:grid-cols-[11rem_1fr]">
            <span className="leading-tight">
              <span className="block font-semibold">{s.name}</span>
              <span className="text-sm text-muted">{s.tilt}° {compass(s.azimuth, locale)}</span>
              <span className="sr-only">: {s.percent.map((v, i) => `${pvgis.years[i]} ${percent(v)}`).join(', ')}</span>
            </span>
            <span aria-hidden className="relative h-11 rounded-lg bg-white">
              <span className="absolute inset-y-0 left-1/2 w-px bg-ink/40" />
              {s.percent.map((v, i) => {
                const top = v === worst.v && s.name === worst.site;
                return <span key={i} className={clsx('absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-ink', top ? 'z-10 bg-sun' : 'bg-ink/75')} style={{ left: `${((v + LIMIT) / (2 * LIMIT)) * 100}%` }} />;
              })}
            </span>
          </li>
        ))}
      </ul>
      <div aria-hidden className="mt-3 ml-[7.5rem] flex justify-between text-sm font-semibold sm:ml-[11.75rem]">
        <span>−{LIMIT} %</span>
        <span>PVGIS</span>
        <span>+{LIMIT} %</span>
      </div>
      <figcaption className="mt-5 text-muted sm:ml-[11.75rem]">{t('Jeder Punkt ist ein Wetterjahr. Gelb ist die größte Abweichung.', 'Every dot is one weather year. Yellow is the largest deviation.')}</figcaption>
    </figure>
  );
}

export function Accuracy() {
  const { t, locale } = useI18n();
  const checks: [string, string][] = [
    [t('Energiebilanz', 'Energy balance'), t('geschlossen bis auf 0,1 %', 'closed to within 0.1%')],
    [t('Dachflächen', 'Roof areas'), t('auf 1 % genau, Neigung und Ausrichtung auf 1°', 'accurate to 1%, pitch and orientation to 1°')],
    [t('Sonnenstand und Schatten', 'Sun position and shade'), t('gegen von Hand gerechnete Fälle', 'against cases worked out by hand')],
    [t('Wirtschaftlichkeit', 'Finances'), t('auf 1 € im Jahr gegen eine unabhängige Rechnung', 'within €1 per year of an independent calculation')],
  ];
  return (
    <section className="mx-auto grid max-w-[88rem] gap-x-20 gap-y-12 px-4 py-20 sm:px-8 lg:grid-cols-[1fr_1.25fr] lg:py-32">
      <div>
        <h2 className="text-4xl font-extrabold lg:text-6xl">{t('So genau rechnet der Planer', 'How accurate the planner is')}</h2>
        <p className="mt-6 max-w-lg text-lg leading-relaxed">
          {t(`Zehn Orte, drei Jahre: So weit liegt unser Jahresertrag neben PVGIS, dem Rechner der EU-Kommission. Erlaubt sind ${LIMIT} %. Die größte Abweichung beträgt ${num(Math.abs(worst.v), locale, 1)} %, in ${worst.site} ${worst.year}.`, `Ten sites, three years: this is how far our yearly yield is from PVGIS, the EU Commission’s calculator. ${LIMIT}% is allowed. The largest deviation is ${num(Math.abs(worst.v), locale, 1)}%, in ${worst.site} in ${worst.year}.`)}
        </p>
        <dl className="mt-8 grid max-w-lg">
          {checks.map(([name, text]) => (
            <div key={name} className="border-t border-line py-3.5">
              <dt className="font-bold">{name}</dt>
              <dd className="text-muted">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 max-w-lg leading-relaxed">{t('Schlägt eine dieser Prüfungen fehl, geht die Änderung am Programm nicht online.', 'If one of these checks fails, the change to the software does not go live.')}</p>
        <Link href="/quellen" className="link mt-5 inline-block text-lg font-semibold">{t('Rechenweg und Quellen', 'Method and sources')}</Link>
      </div>
      <Deviation className="p-5 sm:p-8 lg:p-10" />
    </section>
  );
}
