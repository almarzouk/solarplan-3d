'use client';

import clsx from 'clsx';
import { Sun as SunIcon } from 'lucide-react';
import { sunPosition } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { dateOf } from '@/lib/scene';
import { useDesigner } from '@/lib/store';
import { Slider } from '../ui';

const DAYS = [
  [80, '20.03.'],
  [172, '21.06.'],
  [265, '22.09.'],
  [355, '21.12.'],
] as const;

export function SunBar({ lat, lon }: { lat: number; lon: number }) {
  const { t, locale } = useI18n();
  const sun = useDesigner((s) => s.sun);
  const set = useDesigner((s) => s.set);
  const { elevation } = sunPosition(dateOf(sun.day, sun.hour), lat, lon);
  const day = new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2027, 0, sun.day)));
  const time = `${String(Math.floor(sun.hour)).padStart(2, '0')}:${String(Math.round((sun.hour % 1) * 60)).padStart(2, '0')}`;
  return (
    <div className="absolute inset-x-3 bottom-3 mx-auto max-w-3xl rounded-xl border border-line bg-white/95 px-4 py-2.5 shadow-sm">
      <div className="flex items-center gap-4">
        <button type="button" aria-pressed={sun.on} onClick={() => set({ sun: { ...sun, on: !sun.on } })} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg border border-line aria-pressed:border-sun aria-pressed:bg-sun" aria-label={t('Sonnenstand anzeigen', 'Show sun position')}>
          <SunIcon className="size-5" aria-hidden />
        </button>
        <div className={clsx('grid grow gap-x-6 gap-y-1 sm:grid-cols-2', !sun.on && 'pointer-events-none opacity-40')} inert={!sun.on}>
          <Slider label={t('Uhrzeit', 'Time')} min={4} max={22} step={0.25} value={sun.hour} show={`${time}, ${elevation > 0 ? t(`Sonne ${Math.round(elevation)}° hoch`, `sun ${Math.round(elevation)}° high`) : t('Sonne unter dem Horizont', 'sun below the horizon')}`} onChange={(hour) => set({ sun: { ...sun, hour } })} />
          <div className="max-sm:hidden">
            <Slider label={t('Tag', 'Day')} min={1} max={365} value={sun.day} show={day} onChange={(d) => set({ sun: { ...sun, day: d } })} />
          </div>
          <div className="flex gap-1 sm:hidden">
            {DAYS.map(([d, name]) => (
              <button key={d} type="button" aria-pressed={sun.day === d} onClick={() => set({ sun: { ...sun, day: d } })} className="min-h-9 grow cursor-pointer rounded-md border border-line text-xs font-semibold aria-pressed:bg-petrol-600 aria-pressed:text-white">
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
