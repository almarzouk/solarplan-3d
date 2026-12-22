'use client';

import clsx from 'clsx';
import { useId, useMemo, type ReactNode } from 'react';

export const clock = (hour: number) => {
  const m = Math.round(hour * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

interface Props {
  /** Evenly spaced values from `from` to `to` o'clock, both ends included. */
  values: number[];
  /** Value at the upper edge; without it the curve fills the height. */
  peak?: number;
  from: number;
  to: number;
  hour: number;
  onChange: (hour: number) => void;
  /** Read by screen readers: what the slider changes, and its value in words. */
  label: string;
  text: string;
  /** Shown next to the sun. */
  bubble?: ReactNode;
  /** Hours written below the curve. */
  marks?: number[];
  /** On a picture or dark ground the line is white. */
  dark?: boolean;
  className?: string;
}

/** The day as a curve with the sun on it. The sun is the handle of an ordinary slider, so keyboard and touch just work. */
export function SunCurve({ values, peak, from, to, hour, onChange, label, text, bubble, marks = [], dark, className }: Props) {
  const clip = useId();
  const top = peak ?? Math.max(...values, 0.001);
  const share = (h: number) => (Math.min(to, Math.max(from, h)) - from) / (to - from);
  const { line, area } = useMemo(() => {
    const p = values.map((v, i) => `${((i / (values.length - 1)) * 1000).toFixed(1)} ${(100 - (Math.max(0, v) / top) * 100).toFixed(2)}`);
    return { line: `M${p.join('L')}`, area: `M0 100L${p.join('L')}L1000 100Z` };
  }, [values, top]);
  const k = share(hour) * (values.length - 1);
  const [a, b] = [values[Math.floor(k)], values[Math.ceil(k)]];
  const height = Math.max(0, (a + (b - a) * (k % 1)) / top);
  const x = (s: number) => `calc(1rem + (100% - 2rem) * ${s})`;
  return (
    <div className={clsx('relative select-none', className)}>
      <div className="absolute inset-x-0 top-4 bottom-6">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-y-0 left-4 h-full w-[calc(100%-2rem)] overflow-visible" aria-hidden>
          <defs>
            <clipPath id={clip}>
              <rect x="0" y="-10" width={share(hour) * 1000} height="120" />
            </clipPath>
          </defs>
          <path d={area} fill={dark ? '#fff' : 'var(--color-ink)'} opacity={dark ? 0.22 : 0.08} />
          <path d={area} fill="var(--color-sun)" opacity={dark ? 0.88 : 1} clipPath={`url(#${clip})`} />
          <path d={line} fill="none" stroke={dark ? '#fff' : 'var(--color-ink)'} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <path d="M0 100H1000" stroke={dark ? '#fff' : 'var(--color-ink)'} strokeWidth="1.5" opacity="0.7" vectorEffect="non-scaling-stroke" />
        </svg>
        <input
          type="range"
          className="curve-range peer absolute inset-x-0 -top-4 -bottom-6 z-10 h-[calc(100%+2.5rem)] w-full cursor-ew-resize touch-pan-y"
          min={from}
          max={to}
          step={0.25}
          value={hour}
          aria-label={label}
          aria-valuetext={text}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span
          className={clsx('pointer-events-none absolute size-8 -translate-x-1/2 translate-y-1/2 rounded-full bg-sun ring-3 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4', dark ? 'ring-white peer-focus-visible:outline-white' : 'ring-ink peer-focus-visible:outline-ink')}
          style={{ left: x(share(hour)), bottom: `${height * 100}%` }}
        />
        {bubble && (
          <span className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-full bg-ink px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white" style={{ left: `clamp(5.25rem, ${x(share(hour))}, 100% - 5.25rem)`, bottom: `calc(${height * 100}% + 1.75rem)` }}>
            {bubble}
          </span>
        )}
      </div>
      {marks.map((h) => (
        <span key={h} aria-hidden className={clsx('pointer-events-none absolute bottom-0 -translate-x-1/2 text-xs font-medium', dark ? 'text-white' : 'text-muted')} style={{ left: x(share(h)) }}>
          {h}
        </span>
      ))}
    </div>
  );
}
