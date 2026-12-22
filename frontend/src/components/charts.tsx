'use client';

// Charts drawn at the real width of their place on the page, so that type and lines keep their size on every screen.
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';

const INK = '#13201a';
const MUTED = '#55635b';
const HAIR = '#dfe4dc';
const AXIS = '#7d8981';

export interface Series {
  name: string;
  /** Colour of lines and edges, at least 3:1 on white. */
  color: string;
  /** Lighter colour for areas and bars; they then get an edge in `color`. */
  fill?: string;
  values: number[];
  /** Written next to the name in the legend. */
  sum?: string;
}

/** One meaning, one colour: the same in every chart, figure and legend. */
export const SOLAR = { color: '#c98500', fill: '#ffd11a' };
export const GRID = { color: '#4a63c8' };
export const STORAGE = { color: '#008f6b' };
export const LOAD = { color: INK };

const swatch = (s: Pick<Series, 'color' | 'fill'>): CSSProperties => ({ background: s.fill ?? s.color, boxShadow: s.fill && `inset 0 0 0 1.5px ${s.color}` });

function niceTicks(low: number, high: number, height: number): number[] {
  const span = high - low || 1;
  const raw = span / Math.round(height / 60);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(low / step) * step; v <= Math.ceil(high / step) * step + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

/** The point the pointer or the arrow keys are on. `at` turns a horizontal position into its index. */
function useCursor(count: number, at: (x: number) => number) {
  const [on, setOn] = useState<number | null>(null);
  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i));
  return {
    on,
    handlers: {
      tabIndex: 0,
      onPointerMove: (e: PointerEvent<SVGSVGElement>) => setOn(clamp(at(e.clientX - e.currentTarget.getBoundingClientRect().left))),
      onPointerLeave: () => setOn(null),
      onBlur: () => setOn(null),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setOn((o) => clamp((o ?? -1) + (e.key === 'ArrowRight' ? 1 : -1)));
      },
    },
  };
}

interface FrameProps {
  title: string;
  note?: string;
  series: Series[];
  labels: string[];
  format: (v: number) => string;
  /** First cell of the table: what the rows are, and the unit. */
  corner: string;
  /** Rows of the table; all of them if left out. */
  every?: number;
  hideTitle?: boolean;
  children: ReactNode;
}
function Frame({ title, note, series, labels, format, corner, every = 1, hideTitle, children }: FrameProps) {
  const { t } = useI18n();
  return (
    <figure className="min-w-0">
      <figcaption className={hideTitle ? 'sr-only' : undefined}>
        <span className="block text-xl leading-tight font-bold [font-stretch:108%]">{title}</span>
        {note && <span className="mt-1.5 block text-pretty text-muted">{note}</span>}
      </figcaption>
      {series.length > 1 && (
        <ul className={`${hideTitle ? '' : 'mt-4 '}flex flex-wrap gap-x-5 gap-y-1.5 text-sm font-medium`}>
          {series.map((s) => (
            <li key={s.name} className="flex items-center gap-2">
              <span className="size-3 rounded-[4px]" style={swatch(s)} aria-hidden />
              {s.name} {s.sum && <strong>{s.sum}</strong>}
            </li>
          ))}
        </ul>
      )}
      {children}
      <details className="mt-3 text-sm">
        <summary className="w-fit font-semibold text-muted hover:text-ink">{t('Als Tabelle', 'As a table')}</summary>
        <div className="mt-3 max-h-72 overflow-auto" tabIndex={0} role="region" aria-label={title}>
          <table className="w-full text-right">
            <thead>
              <tr className="border-b border-ink">
                <th scope="col" className="py-1.5 text-left">
                  {corner}
                </th>
                {series.map((s) => (
                  <th key={s.name} scope="col" className="py-1.5 pl-3">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map(
                (l, i) =>
                  i % every === 0 && (
                    <tr key={l + i} className="border-b border-line">
                      <th scope="row" className="py-1.5 text-left font-medium">
                        {l}
                      </th>
                      {series.map((s) => (
                        <td key={s.name} className="py-1.5 pl-3">
                          {format(s.values[i])}
                        </td>
                      ))}
                    </tr>
                  ),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function Tip({ x, width, head, series, index, format }: { x: number; width: number; head: string; series: Series[]; index: number; format: (v: number) => string }) {
  return (
    <div className="pointer-events-none absolute top-0 z-10 rounded-2xl bg-white px-4 py-3 text-sm shadow-float" style={x < width / 2 ? { left: x + 16 } : { right: width - x + 16 }}>
      <p className="mb-1 font-medium text-muted">{head}</p>
      {series.map((s) => (
        <p key={s.name} className="flex items-center gap-2 leading-6 whitespace-nowrap">
          <span className="size-2.5 rounded-[3px]" style={swatch(s)} aria-hidden />
          <strong>{format(s.values[index])}</strong> {series.length > 1 && <span className="text-muted">{s.name}</span>}
        </p>
      ))}
    </div>
  );
}

const PAD = { top: 26, right: 6, bottom: 30 };
const FONT = 13;
/** Room on the left for the longest number on the axis. */
const room = (ticks: string[]) => 12 + FONT * 0.56 * Math.max(...ticks.map((x) => x.length));

function Grid({ ticks, y, left, right, format, unit }: { ticks: number[]; y: (v: number) => number; left: number; right: number; format: (v: number) => string; unit?: string }) {
  return (
    <g fontSize={FONT} fill={MUTED}>
      {unit && (
        <text x={0} y={11} fontWeight={600}>
          {unit}
        </text>
      )}
      {ticks.map((v) => (
        <g key={v}>
          <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke={v ? HAIR : AXIS} />
          <text x={left - 10} y={y(v)} textAnchor="end" dominantBaseline="central">
            {format(v)}
          </text>
        </g>
      ))}
    </g>
  );
}

type ChartProps = Omit<FrameProps, 'children'> & { height?: number; unit?: string };

/** `max`: a common scale for charts that stand side by side. */
export function StackedBars({ height = 280, max, unit, ...f }: ChartProps & { max?: number }) {
  const { labels, series, format, title, note } = f;
  const [ref, width] = useWidth();
  const ticks = niceTicks(0, max ?? Math.max(...labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0))), height);
  const top = ticks[ticks.length - 1];
  const left = room(ticks.map(format));
  const band = (width - left - PAD.right) / labels.length;
  const bar = Math.min(24, band * 0.64);
  const y = (v: number) => height - PAD.bottom - (v / top) * (height - PAD.top - PAD.bottom);
  const { on, handlers } = useCursor(labels.length, (x) => Math.floor((x - left) / band));
  return (
    <Frame {...f}>
      <div ref={ref} className="relative mt-5" style={{ height }}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${height}`} className="block w-full touch-pan-y" role="img" aria-label={[title, note].filter(Boolean).join('. ')} {...handlers}>
            <Grid ticks={ticks} y={y} left={left} right={width - PAD.right} format={format} unit={unit} />
            {on !== null && <rect x={left + band * on} y={PAD.top - 8} width={band} height={height - PAD.top - PAD.bottom + 8} rx={8} fill={INK} opacity={0.06} />}
            {labels.map((l, i) => {
              const x = left + band * i + (band - bar) / 2;
              let base = 0;
              return (
                <g key={l + i}>
                  {series.map((s, k) => {
                    const [y1, y0] = [y(base + s.values[i]), y(base) - (k ? 2 : 0)];
                    base += s.values[i];
                    const last = series.slice(k + 1).every((q) => q.values[i] <= 0);
                    const e = s.fill ? 0.75 : 0;
                    const h = y0 - y1 - 2 * e;
                    if (h <= 0) return null;
                    const r = last ? Math.min(4, h) : 0;
                    const [a, b, w] = [x + e, y1 + e, bar - 2 * e];
                    return <path key={s.name} fill={s.fill ?? s.color} stroke={s.fill && s.color} strokeWidth={2 * e} d={`M${a} ${b + h}V${b + r}Q${a} ${b} ${a + r} ${b}H${a + w - r}Q${a + w} ${b} ${a + w} ${b + r}V${b + h}Z`} />;
                  })}
                  <text x={x + bar / 2} y={height - 8} textAnchor="middle" fontSize={FONT} fill={on === i ? INK : MUTED} fontWeight={on === i ? 700 : 400}>
                    {band < 34 ? l[0] : l}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {on !== null && <Tip x={left + band * (on + 0.5)} width={width} head={labels[on]} series={[...series].reverse()} index={on} format={format} />}
      </div>
    </Frame>
  );
}

/** Series with a `fill` are drawn as areas. `marks`: numbers written at the first or last point. `split`: grey below zero, sun above. */
export function Lines({ height = 300, unit, tick, marks = [], split, ...f }: ChartProps & { tick: (i: number) => string | null; marks?: { index: number; text: string }[]; split?: boolean }) {
  const { labels, series, format, title, note } = f;
  const [ref, width] = useWidth();
  const id = useId();
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0.001, ...all), height);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const left = room(ticks.map(format));
  const n = labels.length;
  const span = width - left - PAD.right;
  const x = (i: number) => left + (i / (n - 1)) * span;
  const y = (v: number) => height - PAD.bottom - ((v - low) / (high - low)) * (height - PAD.top - PAD.bottom);
  const line = (v: number[]) => v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('');
  const area = (v: number[]) => `${line(v)}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`;
  const { on, handlers } = useCursor(n, (px) => Math.round(((px - left) / span) * (n - 1)));
  return (
    <Frame {...f}>
      <div ref={ref} className="relative mt-5" style={{ height }}>
        {width > 0 && (
          <svg viewBox={`0 0 ${width} ${height}`} className="block w-full touch-pan-y" role="img" aria-label={[title, note].filter(Boolean).join('. ')} {...handlers}>
            <defs>
              <clipPath id={`${id}a`}>
                <rect x={0} y={0} width={width} height={Math.max(0, y(0))} />
              </clipPath>
              <clipPath id={`${id}b`}>
                <rect x={0} y={y(0)} width={width} height={height} />
              </clipPath>
            </defs>
            {series.map((s) => s.fill && <path key={s.name} d={area(s.values)} fill={s.fill} />)}
            {split && (
              <>
                <path d={area(series[0].values)} fill={SOLAR.fill} clipPath={`url(#${id}a)`} />
                <path d={area(series[0].values)} fill={INK} opacity={0.1} clipPath={`url(#${id}b)`} />
              </>
            )}
            <Grid ticks={ticks} y={y} left={left} right={width - PAD.right} format={format} unit={unit} />
            {labels.map((_, i) => {
              const text = tick(i);
              return (
                text && (
                  <text key={i} x={x(i)} y={height - 8} textAnchor={i === n - 1 ? 'end' : 'middle'} fontSize={FONT} fill={MUTED}>
                    {text}
                  </text>
                )
              );
            })}
            {series.map((s) => (
              <path key={s.name} d={line(s.values)} fill="none" stroke={s.color} strokeWidth={s.fill ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {on === null &&
              marks.map(({ index: i, text }) => {
                // On a rising line there is room below its start and above its end.
                const [dx, dy, anchor] = i ? [0, -13, 'end' as const] : [13, 17, 'start' as const];
                const [px, py] = [x(i), y(series[0].values[i])];
                return (
                  <g key={text}>
                    <circle cx={px} cy={py} r={5} fill={series[0].color} stroke="#fff" strokeWidth={2} />
                    <text x={px + dx} y={py + dy} textAnchor={anchor} fontSize={15} fontWeight={700} fill={INK}>
                      {text}
                    </text>
                  </g>
                );
              })}
            {on !== null && (
              <g pointerEvents="none">
                <line x1={x(on)} x2={x(on)} y1={PAD.top - 8} y2={height - PAD.bottom} stroke={INK} strokeWidth={1.5} />
                {series.map((s) => (
                  <circle key={s.name} cx={x(on)} cy={y(s.values[on])} r={5} fill={s.fill ?? s.color} stroke={s.fill ? s.color : '#fff'} strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
        )}
        {on !== null && <Tip x={x(on)} width={width} head={labels[on]} series={series} index={on} format={format} />}
      </div>
    </Frame>
  );
}
