'use client';

import clsx from 'clsx';
import { Sun as SunIcon, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { months } from '@/lib/format';
import { sunPosition } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { dateOf } from '@/lib/scene';
import { useDesigner } from '@/lib/store';
import { clock, SunCurve } from '../sun-curve';
import { Slider } from '../ui';

const [FROM, TO] = [4, 22];

/** Time and day for the light in the scene: the curve is the height of the sun on that day. On a phone it opens below the scene, so the roof stays in view. */
export function SunBar({ lat, lon, folded, left = 'lg:left-4' }: { lat: number; lon: number; folded?: boolean; left?: string }) {
  const { t, locale } = useI18n();
  const sun = useDesigner((s) => s.sun);
  const set = useDesigner((s) => s.set);
  const [open, setOpen] = useState(() => !folded && matchMedia('(min-width: 64rem)').matches);
  const heights = useMemo(() => Array.from({ length: (TO - FROM) * 4 + 1 }, (_, i) => Math.max(0, sunPosition(dateOf(sun.day, FROM + i / 4), lat, lon).elevation)), [sun.day, lat, lon]);
  const { elevation } = sunPosition(dateOf(sun.day, sun.hour), lat, lon);
  const day = new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2027, 0, sun.day)));
  const high = elevation > 0 ? t(`Sonne ${Math.round(elevation)}° hoch`, `sun ${Math.round(elevation)}° high`) : t('Sonne unter dem Horizont', 'sun below the horizon');
  const toggle = (
    <button
      type="button"
      aria-expanded={open}
      aria-label={t(`Sonnenstand: ${clock(sun.hour)}, ${day}`, `Position of the sun: ${clock(sun.hour)}, ${day}`)}
      onClick={() => setOpen(!open)}
      className={clsx('flex cursor-pointer items-center gap-2 rounded-full bg-white text-sm font-semibold hover:bg-surface-2', open ? 'absolute top-2 right-2 z-20 size-10 justify-center' : 'min-h-11 pr-4 pl-3 shadow-float')}
    >
      {open ? <X className="size-5" aria-hidden /> : <><SunIcon className="size-5 fill-sun" aria-hidden /> {clock(sun.hour)}, {day}</>}
    </button>
  );
  return (
    <div className={clsx(open ? 'lg:absolute lg:right-4 lg:bottom-4' : 'absolute bottom-3 left-3 lg:bottom-4', left)}>
      {!open ? (
        toggle
      ) : (
        <div className="relative mx-auto grid max-w-[50rem] items-end gap-x-7 gap-y-3 bg-white px-1 pt-9 pb-3 shadow-[0_1px_0_var(--color-line)] sm:grid-cols-[1fr_13rem] sm:px-5 lg:rounded-3xl lg:pb-4 lg:shadow-float">
          {toggle}
          <SunCurve
            className="h-20 sm:h-25"
            values={heights}
            peak={64}
            from={FROM}
            to={TO}
            hour={sun.hour}
            onChange={(hour) => set({ sun: { ...sun, hour } })}
            marks={[6, 9, 12, 15, 18, 21]}
            label={t('Uhrzeit', 'Time')}
            text={t(`${clock(sun.hour)} Uhr, ${high}`, `${clock(sun.hour)}, ${high}`)}
            bubble={`${clock(sun.hour)} · ${elevation > 0 ? `${Math.round(elevation)}°` : t('Nacht', 'night')}`}
          />
          <div className="max-sm:px-3">
            <Slider label={t('Tag', 'Day')} min={1} max={365} value={sun.day} show={day} onChange={(d) => set({ sun: { ...sun, day: d } })} />
            <p aria-hidden className="-mt-0.5 flex justify-between px-1.5 text-xs font-medium text-muted max-sm:hidden">
              {months(locale).map((m, i) => (
                <span key={i}>{m[0]}</span>
              ))}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
