'use client';

import { useState } from 'react';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useDesigner } from '@/lib/store';
import type { Config, Demand } from '@/lib/types';
import { Check, Choice, NumberField, Notice, SelectField, Slider, TextField } from '../ui';
import { MeterUpload } from './meter-upload';

const HOUSEHOLD = [1500, 2500, 3500, 4000, 5000];

export function StepDemand({ config }: { config: Config }) {
  const { t, locale } = useI18n();
  const { design, change } = useDesigner();
  const { demand } = design;
  const home = design.segment === 'home';
  const [source, setSource] = useState<'hours' | 'meter'>(demand.kind === 'meter' ? 'meter' : 'hours');
  const set = (patch: Partial<Demand>, tag?: string) => change((d) => ({ ...d, demand: { ...d.demand, ...patch } }), tag);
  const batteries = [0, ...config.catalog.filter((c) => c.kind === 'battery').map((c) => c.capacity_kwh ?? 0)];
  const days = t('Mo Di Mi Do Fr Sa So', 'Mon Tue Wed Thu Fri Sat Sun').split(' ');
  const hour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;
  const tariff = config.tariffs.find((x) => x.valid_from <= design.commissioning && design.commissioning <= x.valid_to);
  const last = config.tariffs.map((x) => x.valid_to).sort().at(-1);
  const first = config.tariffs.map((x) => x.valid_from).sort()[0];

  return (
    <div className="grid gap-7">
      <h2 className="text-3xl font-extrabold">{t('Ihr Verbrauch', 'Your usage')}</h2>
      {home && (
        <Choice
          legend={t('Personen im Haushalt', 'People in the household')}
          value={String(HOUSEHOLD.indexOf(demand.annual_kwh) + 1)}
          onChange={(v) => set({ annual_kwh: HOUSEHOLD[Number(v) - 1] })}
          options={HOUSEHOLD.map((_, i) => ({ value: String(i + 1), label: i === 4 ? '5+' : String(i + 1) }))}
        />
      )}
      {!home && (
        <Choice
          legend={t('Woher kommen die Verbrauchswerte?', 'Where does the usage data come from?')}
          value={source}
          onChange={(v) => {
            setSource(v);
            if (v === 'hours') set({ kind: 'business', meter_id: null });
          }}
          options={[
            { value: 'hours', label: t('Betriebszeiten', 'Opening hours') },
            { value: 'meter', label: t('Lastgang (CSV)', 'Meter file (CSV)') },
          ]}
        />
      )}
      {!home && source === 'meter' && <MeterUpload />}
      {(home || source === 'hours') && <NumberField
        label={home ? t('Haushaltsstrom im Jahr', 'Household electricity per year') : t('Stromverbrauch im Jahr', 'Electricity use per year')}
        hint={home ? t('Steht auf Ihrer Stromrechnung. Ohne Wärmepumpe und E-Auto.', 'Shown on your electricity bill. Without heat pump and electric car.') : t('Steht auf Ihrer Stromrechnung.', 'Shown on your electricity bill.')}
        unit="kWh"
        min={500}
        max={2000000}
        step={100}
        value={demand.annual_kwh}
        onChange={(annual_kwh) => set({ annual_kwh }, 'kwh')}
      />}
      {!home && source === 'hours' && (
        <fieldset className="grid gap-4">
          <legend className="mb-2 text-sm font-semibold">{t('Betriebszeiten', 'Opening hours')}</legend>
          <div className="grid grid-cols-7 gap-1.5">
            {days.map((d, i) => {
              const on = demand.hours.weekdays.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => set({ hours: { ...demand.hours, weekdays: on ? demand.hours.weekdays.filter((x) => x !== i) : [...demand.hours.weekdays, i].sort() } })} className="min-h-11 cursor-pointer rounded-xl bg-surface-2 text-sm font-semibold hover:bg-line aria-pressed:bg-ink aria-pressed:text-white">
                  {d}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <SelectField label={t('Beginn', 'Start')} value={demand.hours.start} onChange={(e) => set({ hours: { ...demand.hours, start: Number(e.target.value) } })}>
              {Array.from({ length: 48 }, (_, i) => i / 2).filter((h) => h < demand.hours.end && h <= 23).map((h) => (
                <option key={h} value={h}>{hour(h)}</option>
              ))}
            </SelectField>
            <SelectField label={t('Ende', 'End')} value={demand.hours.end} onChange={(e) => set({ hours: { ...demand.hours, end: Number(e.target.value) } })}>
              {Array.from({ length: 48 }, (_, i) => (i + 1) / 2).filter((h) => h > demand.hours.start && h >= 1).map((h) => (
                <option key={h} value={h}>{hour(h)}</option>
              ))}
            </SelectField>
          </div>
          <Slider label={t('Grundlast außerhalb der Betriebszeit', 'Base load outside opening hours')} min={0} max={1} step={0.05} value={demand.hours.base_share} show={`${Math.round(demand.hours.base_share * 100)} %`} onChange={(base_share) => set({ hours: { ...demand.hours, base_share } }, 'base')} />
        </fieldset>
      )}

      <div className="divide-y divide-line rounded-2xl bg-surface px-4 py-1.5">
        <div className="py-1">
          <Check
            label={t('Wärmepumpe', 'Heat pump')}
            hint={t('Verbrauch folgt der Außentemperatur Ihres Standorts.', 'Its use follows the outdoor temperature at your location.')}
            checked={!!demand.heat_pump}
            onChange={(on) => set({ heat_pump: on ? { heat_kwh: home ? 12000 : 40000, seasonal_cop: 3.4 } : null })}
          />
          {demand.heat_pump && (
            <div className="grid grid-cols-2 gap-3 pt-2 pb-3">
              <NumberField label={t('Wärmebedarf', 'Heat demand')} unit="kWh" min={1000} max={300000} step={500} value={demand.heat_pump.heat_kwh} onChange={(heat_kwh) => set({ heat_pump: { ...demand.heat_pump!, heat_kwh } }, 'heat')} />
              <NumberField label={t('Jahresarbeitszahl', 'Seasonal COP')} min={2} max={6} step={0.1} value={demand.heat_pump.seasonal_cop} onChange={(seasonal_cop) => set({ heat_pump: { ...demand.heat_pump!, seasonal_cop } }, 'cop')} />
            </div>
          )}
        </div>
        <div className="py-1">
          <Check label={t('Elektroauto mit Wallbox', 'Electric car with wallbox')} checked={!!demand.car} onChange={(on) => set({ car: on ? { km_per_year: 12000, kwh_per_100km: 19, solar_led: true, home_by_day: false } : null })} />
          {demand.car && (
            <div className="grid gap-2 pt-2 pb-3">
              <div className="grid grid-cols-2 gap-3">
                <NumberField label={t('Kilometer im Jahr', 'Kilometres per year')} unit="km" min={500} max={200000} step={500} value={demand.car.km_per_year} onChange={(km_per_year) => set({ car: { ...demand.car!, km_per_year } }, 'km')} />
                <NumberField label={t('je 100 km', 'per 100 km')} unit="kWh" min={10} max={40} value={demand.car.kwh_per_100km} onChange={(kwh_per_100km) => set({ car: { ...demand.car!, kwh_per_100km } }, 'per100')} />
              </div>
              <Check label={t('Lädt bevorzugt mit Solarstrom', 'Charges with solar power first')} checked={demand.car.solar_led} onChange={(solar_led) => set({ car: { ...demand.car!, solar_led } })} />
              <Check label={t('Steht werktags tagsüber zu Hause', 'Parked at home on weekdays')} checked={demand.car.home_by_day} onChange={(home_by_day) => set({ car: { ...demand.car!, home_by_day } })} />
            </div>
          )}
        </div>
      </div>

      <Slider
        label={t('Batteriespeicher', 'Battery storage')}
        min={0}
        max={batteries.length - 1}
        value={Math.max(0, batteries.indexOf(design.battery_kwh))}
        show={design.battery_kwh ? `${num(design.battery_kwh, locale, design.battery_kwh % 1 ? 1 : 0)} kWh` : t('ohne', 'none')}
        onChange={(i) => change((d) => ({ ...d, battery_kwh: batteries[i] }), 'battery')}
      />

      <div className="grid grid-cols-2 gap-3">
        <NumberField label={home ? t('Strompreis', 'Electricity price') : t('Strompreis, netto', 'Electricity price, net')} unit="ct/kWh" min={5} max={100} step={0.5} value={design.price_ct} onChange={(price_ct) => change((d) => ({ ...d, price_ct }), 'price')} />
        <NumberField label={t('Preisanstieg im Jahr', 'Price rise per year')} unit="%" min={0} max={8} step={0.5} value={Math.round(design.price_increase * 1000) / 10} onChange={(v) => change((d) => ({ ...d, price_increase: v / 100 }), 'rise')} />
      </div>
      <div className="grid gap-2">
        <TextField label={t('Geplante Inbetriebnahme', 'Planned commissioning')} type="date" min={first} max={last} value={design.commissioning} onChange={(e) => e.target.value && change((d) => ({ ...d, commissioning: e.target.value }), 'date')} hint={tariff ? tariff.name : undefined} error={tariff ? undefined : t('Für dieses Datum ist noch keine Einspeiseregel hinterlegt.', 'No feed-in rule is on file for this date yet.')} />
        {tariff?.status === 'pending_approval' && (
          <Notice tone="warn" title={t('Einspeisevergütung noch nicht gesichert', 'Feed-in payment not yet certain')}>
            {t('Das EEG 2027 ist beschlossen, die Genehmigung der EU-Kommission steht noch aus. Das Ergebnis zeigt deshalb auch den Fall ohne Vergütung.', 'The EEG 2027 has been adopted but EU approval is pending. The result therefore also shows the case without payment.')}
          </Notice>
        )}
      </div>
      <div className="rounded-2xl bg-surface px-4 py-1.5">
        <Check
          label={t('Smart Meter und Steuerbox sind eingebaut', 'Smart meter and control box are installed')}
          hint={t('Ohne sie darf die Anlage nur einen Teil ihrer Leistung einspeisen.', 'Without them, only part of the output may be fed in.')}
          checked={design.controllable}
          onChange={(controllable) => change((d) => ({ ...d, controllable }))}
        />
      </div>
    </div>
  );
}
