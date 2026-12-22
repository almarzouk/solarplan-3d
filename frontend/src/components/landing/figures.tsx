'use client';

import { eur, months, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { design, figures as f } from './example';

/** One year of the example house on a field of rapeseed yellow. */
export function Figures() {
  const { t, locale } = useI18n();
  const years = (v: number) => t(`${num(v, locale, 1)} Jahre`, `${num(v, locale, 1)} years`);
  const facts: [string, string, string][] = [
    [pct(f.autarky.mean, locale), t(`des Verbrauchs kommen vom eigenen Dach, je nach Jahr ${pct(f.autarky.low, locale)} bis ${pct(f.autarky.high, locale)}.`, `of the usage comes from the roof, between ${pct(f.autarky.low, locale)} and ${pct(f.autarky.high, locale)} depending on the year.`), t('Autarkie', 'Self-sufficiency')],
    [eur(f.first_year_benefit.mean, locale), t(`Ersparnis und Einspeisung im ersten Jahr, zwischen ${eur(f.first_year_benefit.low, locale)} und ${eur(f.first_year_benefit.high, locale)}.`, `saved and earned in the first year, between ${eur(f.first_year_benefit.low, locale)} and ${eur(f.first_year_benefit.high, locale)}.`), t('Vorteil', 'Benefit')],
    [years(f.payback_years.mean!), t(`bis die Anlage bezahlt ist. Die Spanne reicht von ${num(f.payback_years.low!, locale, 1)} bis ${num(f.payback_years.high!, locale, 1)}.`, `until the system has paid for itself. The range is ${num(f.payback_years.low!, locale, 1)} to ${num(f.payback_years.high!, locale, 1)}.`), t('Amortisation', 'Payback')],
  ];
  return (
    <section className="bg-sun">
      <div className="mx-auto max-w-[88rem] px-4 py-16 sm:px-8 lg:py-28">
        <h2 className="max-w-2xl text-2xl font-bold lg:text-3xl">{t(`Ein Jahr auf diesem Dach: ${f.module_count} Module, ein Speicher mit ${num(design.battery_kwh, locale)} kWh und ${num(f.load_kwh.mean, locale)} kWh Verbrauch`, `One year on this roof: ${f.module_count} modules, a ${num(design.battery_kwh, locale)} kWh battery and ${num(f.load_kwh.mean, locale)} kWh of usage`)}</h2>
        <div className="mt-8 grid items-end gap-x-16 gap-y-12 lg:mt-4 lg:grid-cols-[1.25fr_1fr]">
          <div>
            <p className="figure-type -ml-[0.045em] text-[clamp(5rem,14.5vw,13.5rem)]">
              {num(f.pv_kwh.mean, locale)}
              <span className="ml-[0.12em] text-[0.34em] tracking-tight">kWh</span>
            </p>
            <p className="mt-5 max-w-lg text-lg leading-relaxed font-medium lg:text-xl">
              {t(`Solarstrom liefert die Anlage im Durchschnitt. Je nach Wetterjahr sind es ${num(f.pv_kwh.low, locale)} bis ${num(f.pv_kwh.high, locale)} kWh.`, `of solar power on average. Depending on the weather it is ${num(f.pv_kwh.low, locale)} to ${num(f.pv_kwh.high, locale)} kWh.`)}
            </p>
          </div>
          <Year />
        </div>
        <dl className="mt-16 grid gap-x-16 gap-y-10 border-t-2 border-ink pt-10 md:grid-cols-3 lg:mt-24">
          {facts.map(([value, text, name]) => (
            <div key={name}>
              <dt className="sr-only">{name}</dt>
              <dd>
                <span className="figure-type block text-5xl lg:text-6xl">{value}</span>
                <span className="mt-3 block max-w-xs leading-relaxed font-medium">{text}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Year() {
  const { t, locale } = useI18n();
  const { pv, load, import: bought } = f.monthly;
  const top = Math.max(...pv, ...load);
  const names = months(locale);
  const winter = Math.round(bought[11]);
  return (
    <figure>
      <div role="img" aria-label={t(`Solarstrom und Verbrauch je Monat. Im Juni ${num(pv[5], locale)} kWh vom Dach bei ${num(load[5], locale)} kWh Verbrauch, im Dezember ${num(pv[11], locale)} bei ${num(load[11], locale)}.`, `Solar power and usage per month. In June ${num(pv[5], locale)} kWh from the roof with ${num(load[5], locale)} kWh of usage, in December ${num(pv[11], locale)} with ${num(load[11], locale)}.`)} className="grid h-56 grid-cols-12 gap-1.5 lg:h-72 lg:gap-2">
        {pv.map((v, i) => (
          <div key={i} className="flex min-w-0 flex-col">
            <div className="relative grow">
              <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-ink" style={{ height: `${(v / top) * 100}%` }} />
              <div className="absolute -inset-x-0.5 bottom-0 rounded-t-md border-2 border-b-0 border-ink bg-white mix-blend-normal" style={{ height: `${(load[i] / top) * 100}%`, opacity: load[i] > v ? 1 : 0.92 }} />
              {load[i] > v && <div className="absolute inset-x-0 bottom-0 rounded-t-sm bg-ink" style={{ height: `${(v / top) * 100}%` }} />}
            </div>
            <span className="mt-2 text-center text-xs font-semibold">{names[i].slice(0, 1)}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-4 leading-relaxed font-medium">
        <span className="mr-4 inline-flex items-center gap-2"><span className="size-3 rounded-[3px] bg-ink" aria-hidden /> {t('Solarstrom', 'Solar power')}</span>
        <span className="inline-flex items-center gap-2"><span className="size-3 rounded-[3px] border-2 border-ink bg-white" aria-hidden /> {t('Verbrauch', 'Usage')}</span>
        <span className="mt-2 block">{t(`Von April bis September reicht das Dach fast allein. Im Dezember kauft auch dieses Haus noch ${num(winter, locale)} kWh dazu.`, `From April to September the roof is almost enough on its own. In December even this house still buys ${num(winter, locale)} kWh.`)}</span>
      </figcaption>
    </figure>
  );
}
