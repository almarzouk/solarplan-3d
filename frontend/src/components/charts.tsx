'use client';

import { useId, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';

const INK = '#10242b';
const MUTED = '#4d6169';
const GRID = '#e3e9eb';

export interface Series {
  name: string;
  color: string;
  values: number[];
}

function niceTicks(low: number, high: number, n = 4): number[] {
  const span = high - low || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(low / step) * step; v <= Math.ceil(high / step) * step + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

function Frame({ title, note, series, table, children, legend = true }: { title: string; note?: string; series: Series[]; table: ReactNode; children: ReactNode; legend?: boolean }) {
  const { t } = useI18n();
  return (
    <figure className="min-w-0">
      <figcaption>
        <span className="block font-semibold">{title}</span>
        {note && <span className="block text-sm text-muted">{note}</span>}
      </figcaption>
      {legend && series.length > 1 && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span className="size-3 rounded-[3px]" style={{ background: s.color }} aria-hidden />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      {children}
      <details className="mt-1 text-sm">
        <summary className="cursor-pointer font-medium text-petrol-700">{t('Als Tabelle', 'As a table')}</summary>
        <div className="mt-2 max-h-72 overflow-auto" tabIndex={0} role="region" aria-label={title}>
          {table}
        </div>
      </details>
    </figure>
  );
}

function DataTable({ labels, series, format, corner }: { labels: string[]; series: Series[]; format: (v: number) => string; corner: string }) {
  return (
    <table className="tabular w-full text-right">
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className="py-1 text-left">{corner}</th>
          {series.map((s) => (
            <th key={s.name} scope="col" className="py-1 pl-3">{s.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {labels.map((l, i) => (
          <tr key={l + i} className="border-b border-line/60">
            <th scope="row" className="py-1 text-left font-medium">{l}</th>
            {series.map((s) => (
              <td key={s.name} className="py-1 pl-3">{format(s.values[i])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Tip({ x, w, lines, head }: { x: number; w: number; head: string; lines: [string, string, string][] }) {
  const left = x < w / 2;
  return (
    <div className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-white px-3 py-2 text-sm shadow-md" style={left ? { left: `calc(${(x / w) * 100}% + 14px)` } : { right: `calc(${100 - (x / w) * 100}% + 14px)` }}>
      <p className="font-semibold">{head}</p>
      {lines.map(([name, value, color]) => (
        <p key={name} className="tabular flex items-center gap-2 whitespace-nowrap">
          <span className="size-2.5 rounded-[2px]" style={{ background: color }} aria-hidden />
          <strong>{value}</strong> <span className="text-muted">{name}</span>
        </p>
      ))}
    </div>
  );
}

const W = 560;
const H = 250;
const PAD = { r: 10, t: 14, b: 26 };
/** Room on the left for the longest axis label. */
const margins = (labels: string[]) => ({ ...PAD, l: Math.max(34, 16 + 6.8 * Math.max(...labels.map((x) => x.length))) });

export function StackedBars({ title, note, labels, series, format, corner }: { title: string; note?: string; labels: string[]; series: Series[]; format: (v: number) => string; corner: string }) {
  const [on, setOn] = useState<number | null>(null);
  const totals = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const ticks = niceTicks(0, Math.max(...totals));
  const top = ticks[ticks.length - 1];
  const M = margins(ticks.map(format));
  const y = (v: number) => H - M.b - (v / top) * (H - M.t - M.b);
  const band = (W - M.l - M.r) / labels.length;
  const bw = Math.min(24, band * 0.62);
  return (
    <Frame title={title} note={note} series={series} table={<DataTable labels={labels} series={series} format={format} corner={corner} />}>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${title}. ${note ?? ''}`} onPointerLeave={() => setOn(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} stroke={v ? GRID : '#a9b7bc'} />
              <text x={M.l - 7} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize="12" fill={MUTED} className="tabular">{format(v)}</text>
            </g>
          ))}
          {labels.map((l, i) => {
            const x = M.l + band * i + (band - bw) / 2;
            let base = 0;
            return (
              <g key={l + i} onPointerEnter={() => setOn(i)} opacity={on === null || on === i ? 1 : 0.45}>
                <rect x={M.l + band * i} y={M.t} width={band} height={H - M.t - M.b} fill="transparent" />
                {series.map((s, k) => {
                  const v = s.values[i];
                  const [y1, y0] = [y(base + v), y(base)];
                  base += v;
                  const last = k === series.length - 1 || series.slice(k + 1).every((q) => q.values[i] <= 0);
                  const h = Math.max(0, y0 - y1 - (k > 0 ? 2 : 0));
                  const r = last ? Math.min(4, h) : 0;
                  return <path key={s.name} fill={s.color} d={`M${x} ${y1 + h}V${y1 + r}Q${x} ${y1} ${x + r} ${y1}H${x + bw - r}Q${x + bw} ${y1} ${x + bw} ${y1 + r}V${y1 + h}Z`} />;
                })}
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="12" fill={on === i ? INK : MUTED}>{l}</text>
              </g>
            );
          })}
        </svg>
        {on !== null && <Tip x={M.l + band * (on + 0.5)} w={W} head={labels[on]} lines={series.map((s) => [s.name, format(s.values[on]), s.color] as [string, string, string]).reverse()} />}
      </div>
    </Frame>
  );
}

export function Lines({ title, note, labels, series, format, corner, tick, area, tableEvery = 1 }: { title: string; note?: string; labels: string[]; series: Series[]; format: (v: number) => string; corner: string; tick: (i: number) => string | null; area?: string; tableEvery?: number }) {
  const [on, setOn] = useState<number | null>(null);
  const id = useId();
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0.001, ...all));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const M = margins(ticks.map(format));
  const n = labels.length;
  const x = (i: number) => M.l + (i / (n - 1)) * (W - M.l - M.r);
  const y = (v: number) => H - M.b - ((v - low) / (high - low)) * (H - M.t - M.b);
  const d = (v: number[]) => v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('');
  const rows = labels.map((_, i) => i).filter((i) => i % tableEvery === 0);
  const step = (k: number) => setOn((o) => Math.min(n - 1, Math.max(0, (o ?? 0) + k)));
  return (
    <Frame title={title} note={note} series={series} table={<DataTable labels={rows.map((i) => labels[i])} series={series.map((s) => ({ ...s, values: rows.map((i) => s.values[i]) }))} format={format} corner={corner} />}>
      <div className="relative mt-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-labelledby={id}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              step(e.key === 'ArrowRight' ? 1 : -1);
            }
          }}
          onBlur={() => setOn(null)}
          onPointerLeave={() => setOn(null)}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            setOn(Math.min(n - 1, Math.max(0, Math.round(((px - M.l) / (W - M.l - M.r)) * (n - 1)))));
          }}
        >
          <title id={id}>{`${title}. ${note ?? ''}`}</title>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} stroke={v ? GRID : '#8d9da3'} />
              <text x={M.l - 7} y={y(v)} textAnchor="end" dominantBaseline="central" fontSize="12" fill={MUTED} className="tabular">{format(v)}</text>
            </g>
          ))}
          {labels.map((_, i) => tick(i) && <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="12" fill={MUTED}>{tick(i)}</text>)}
          {series.filter((s) => s.name === area).map((s) => <path key={s.name} d={`${d(s.values)}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={s.color} opacity={0.16} />)}
          {series.map((s) => <path key={s.name} d={d(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />)}
          {on !== null && (
            <g pointerEvents="none">
              <line x1={x(on)} x2={x(on)} y1={M.t} y2={H - M.b} stroke={MUTED} />
              {series.map((s) => <circle key={s.name} cx={x(on)} cy={y(s.values[on])} r="4.500" fill={s.color} stroke="#fff" strokeWidth="2" />)}
            </g>
          )}
        </svg>
        {on !== null && <Tip x={x(on)} w={W} head={labels[on]} lines={series.map((s) => [s.name, format(s.values[on]), s.color])} />}
      </div>
    </Frame>
  );
}
