'use client';

import { Minus, Plus } from 'lucide-react';
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { fits, footprint, planToUv, rectRing, round2, snap, toXyz, type Size } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { clearRoof, dragTag, useDesigner } from '@/lib/store';
import type { BuildingGeometry, Design, Face, Module, Vec2 } from '@/lib/types';

export const Credit = ({ text }: { text: string }) => <p className="pointer-events-none absolute bottom-1 left-2 z-10 max-w-[70%] rounded bg-white/85 px-1.5 py-0.5 text-[11px] leading-tight text-ink">{text}</p>;

interface Props {
  design: Design;
  building: BuildingGeometry;
  size: Size;
  clearance: number;
  color: (m: Module) => string;
  /** Corners of the outline can be dragged in the first step only. */
  editOutline: boolean;
  onFace: (f: Face, uv: Vec2) => void;
}
type Drag = { kind: 'modules' | 'roof_obstacle' | 'tree' | 'box' | 'corner' | 'pan'; ids: string[]; face?: Face; from: Vec2; before: { id: string; x: number; y: number }[]; tag: string; view?: Vec2 };

const path = (pts: Vec2[]) => pts.map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`).join(' ');

export function TopView({ design, building, size, clearance, color, editOutline, onFace }: Props) {
  const { t } = useI18n();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const [zoom, setZoom] = useState(1);
  const [centre, setCentre] = useState<Vec2>([0, 0]);
  const { selection, tool, draft, change, set } = useDesigner();
  const faces = useMemo(() => new Map(building.faces.map((f) => [f.id, f])), [building.faces]);
  const reach = useMemo(
    () =>
      Math.max(
        ...building.footprint.map((p) => Math.hypot(...p)),
        ...design.trees.map((x) => Math.hypot(x.x, x.y) + x.radius),
        ...design.boxes.map((x) => Math.hypot(x.x, x.y) + Math.max(x.w, x.d) / 2),
        6,
      ) + 2,
    // Keep the frame still while something is dragged; it adapts when the number of things changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [building.footprint.length, design.trees.length, design.boxes.length, building.aerial?.url, design.building.source === 'manual' && design.building.azimuth],
  );
  const half = reach / zoom;
  const plan = (f: Face, p: Vec2): Vec2 => {
    const q = toXyz(f, p[0], p[1]);
    return [q[0], q[1]];
  };
  const at = (e: { clientX: number; clientY: number }): Vec2 => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, -p.y];
  };

  const start = (e: RPointerEvent, d: Omit<Drag, 'from' | 'tag'>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    moved.current = false;
    const p = at(e);
    drag.current = { ...d, from: d.face ? planToUv(d.face, ...p) : p, tag: dragTag(), view: centre };
    svg.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = at(e);
    const q = d.face ? planToUv(d.face, ...p) : p;
    const [dx, dy] = [q[0] - d.from[0], q[1] - d.from[1]];
    if (!moved.current && Math.hypot(dx, dy) < 0.05) return;
    moved.current = true;
    if (d.kind === 'pan') return setCentre([centre[0] - dx, centre[1] - dy]);
    const shift = <I extends { id: string; x: number; y: number }>(items: I[]) =>
      items.map((i) => {
        const o = d.before.find((b) => b.id === i.id);
        return o ? { ...i, x: round2(o.x + dx), y: round2(o.y + dy) } : i;
      });
    change((s) => {
      if (d.kind === 'corner') {
        if (s.building.source !== 'manual') return s;
        const k = Number(d.ids[0]);
        const o = d.before[0];
        return clearRoof({ ...s, building: { ...s.building, footprint: s.building.footprint.map((c, i): Vec2 => (i === k ? [round2(o.x + dx), round2(o.y + dy)] : c)) } });
      }
      if (d.kind === 'roof_obstacle') return { ...s, roof_obstacles: shift(s.roof_obstacles) };
      if (d.kind === 'tree') return { ...s, trees: shift(s.trees) };
      if (d.kind === 'box') return { ...s, boxes: shift(s.boxes) };
      const modules = shift(s.modules);
      return { ...s, modules: d.ids.length === 1 ? modules.map((m) => (m.id === d.ids[0] ? snap(m, modules, size) : m)) : modules };
    }, d.tag);
  };
  const end = () => {
    drag.current = null;
  };

  const picked = selection?.type === 'module' ? selection.ids : [];
  const grab = tool === 'select';
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => s > half / 4) ?? 50;
  const [cx, cy] = centre;
  const manual = design.building.source === 'manual' ? design.building : null;
  const corners = manual?.footprint ?? [];
  const { aerial } = building;

  return (
    <div className="absolute inset-0 bg-[#eef2ea]">
      <svg
        ref={svg}
        className="size-full touch-none select-none"
        viewBox={`${cx - half} ${-cy - half} ${2 * half} ${2 * half}`}
        role="group"
        aria-label={t('Dach von oben, Norden ist oben', 'Roof from above, north is up')}
        onPointerDown={(e) => {
          if (grab) set({ selection: null });
          start(e, { kind: 'pan', ids: [], before: [] });
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        style={{ cursor: grab ? 'grab' : 'crosshair' }}
      >
        <defs>
          <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M1 0H0V1" fill="none" stroke="#d5dccf" strokeWidth={half / 700} />
          </pattern>
        </defs>
        <rect x={cx - half * 3} y={-cy - half * 3} width={half * 6} height={half * 6} fill="url(#grid)" />
        {aerial && <image href={aerial.url} x={-aerial.size / 2} y={-aerial.size / 2} width={aerial.size} height={aerial.size} transform={`rotate(${-aerial.rotation})`} preserveAspectRatio="none" />}
        {!aerial && building.neighbours.flatMap((n, i) => n.roofs.map((r, k) => <polygon key={`${i}-${k}`} points={path(r.map((p): Vec2 => [p[0], p[1]]))} fill="#d9d9d4" stroke="#b5bab5" strokeWidth={half / 500} />))}
        {design.boxes.map((b) => (
          <g key={b.id} transform={`translate(${b.x} ${-b.y}) rotate(${-b.rot})`} style={{ cursor: grab ? 'move' : undefined }} onPointerDown={(e) => { if (!grab) return; set({ selection: { type: 'box', id: b.id } }); start(e, { kind: 'box', ids: [b.id], before: [b] }); }}>
            <rect x={-b.w / 2} y={-b.d / 2} width={b.w} height={b.d} fill={selection?.type === 'box' && selection.id === b.id ? '#ffe08a' : '#d3d9da'} stroke="#7d8b90" strokeWidth={half / 300} />
          </g>
        ))}
        {building.faces.map((f) => {
          const on = selection?.type === 'face' && selection.id === f.id;
          return (
            <g key={f.id}>
              <polygon
                points={path(f.polygon.map((p): Vec2 => [p[0], p[1]]))}
                fill={f.flat ? (on ? '#e2d3b0' : '#c8ced0') : on ? '#d59a7e' : '#b67765'}
                fillOpacity={aerial ? 0.25 : 1}
                stroke="#fff"
                strokeWidth={half / 250}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  onFace(f, planToUv(f, ...at(e)));
                }}
              />
              {(on || !grab) && (f.usable ?? []).map((r, i) => <polygon key={i} points={path(r.map((p) => plan(f, p)))} fill="none" stroke="#fff" strokeDasharray={`${half / 60}`} strokeWidth={half / 300} pointerEvents="none" />)}
            </g>
          );
        })}
        {design.modules.map((m) => {
          const f = faces.get(m.face);
          if (!f) return null;
          const on = picked.includes(m.id);
          const ok = !on || fits(f, m, design.modules, design.roof_obstacles, size, clearance);
          return (
            <polygon
              key={m.id}
              points={path(footprint(m, size).map((p) => plan(f, p)))}
              fill={ok ? (on ? '#ffbf1f' : color(m)) : '#d32f2f'}
              stroke="#d6dde0"
              strokeWidth={half / 450}
              pointerEvents={grab ? undefined : 'none'}
              style={{ cursor: 'move' }}
              onPointerDown={(e) => {
                const ids = e.shiftKey ? (on ? picked.filter((i) => i !== m.id) : [...picked, m.id]) : on ? picked : [m.id];
                set({ selection: ids.length ? { type: 'module', ids } : null });
                start(e, { kind: 'modules', ids, face: f, before: design.modules.filter((x) => ids.includes(x.id) && x.face === m.face) });
              }}
            />
          );
        })}
        {design.roof_obstacles.map((o) => {
          const f = faces.get(o.face);
          return (
            f && (
              <polygon
                key={o.id}
                points={path(rectRing(o).map((p) => plan(f, p)))}
                fill={selection?.type === 'roof_obstacle' && selection.id === o.id ? '#ffbf1f' : { window: '#8fb9c9', chimney: '#6e3c30', blocked: '#8c979b' }[o.kind]}
                stroke="#33464c"
                strokeWidth={half / 350}
                style={{ cursor: grab ? 'move' : undefined }}
                onPointerDown={(e) => {
                  if (!grab) return;
                  set({ selection: { type: 'roof_obstacle', id: o.id } });
                  start(e, { kind: 'roof_obstacle', ids: [o.id], face: f, before: [o] });
                }}
              />
            )
          );
        })}
        {design.trees.map((x) => (
          <circle key={x.id} cx={x.x} cy={-x.y} r={x.radius} fill={selection?.type === 'tree' && selection.id === x.id ? '#ffd257' : '#6f9d68'} fillOpacity={0.85} stroke="#3f6a3b" strokeWidth={half / 350} style={{ cursor: grab ? 'move' : undefined }} onPointerDown={(e) => { if (!grab) return; set({ selection: { type: 'tree', id: x.id } }); start(e, { kind: 'tree', ids: [x.id], before: [x] }); }} />
        ))}
        {draft && faces.get(draft.face) && (
          <g pointerEvents="none">
            <polygon points={path(draft.points.map((p) => plan(faces.get(draft.face)!, p)))} fill="#ffbf1f" fillOpacity={0.3} stroke="#ffbf1f" strokeWidth={half / 150} />
            {draft.points.map((p, i) => {
              const q = plan(faces.get(draft.face)!, p);
              return <circle key={i} cx={q[0]} cy={-q[1]} r={half / 60} fill="#ffbf1f" stroke="#10242b" strokeWidth={half / 400} />;
            })}
          </g>
        )}
        {editOutline &&
          manual &&
          corners.map((c, i) => {
            const n = corners[(i + 1) % corners.length];
            const len = Math.hypot(n[0] - c[0], n[1] - c[1]);
            const mid: Vec2 = [(c[0] + n[0]) / 2, (c[1] + n[1]) / 2];
            const party = manual!.party_edges.includes(i);
            return (
              <g key={i}>
                <line x1={c[0]} y1={-c[1]} x2={n[0]} y2={-n[1]} stroke={party ? '#8a5200' : '#0a5156'} strokeWidth={half / (party ? 70 : 130)} pointerEvents="none" />
                <g transform={`translate(${mid[0]} ${-mid[1]})`} pointerEvents="none">
                  <rect x={-half / 9} y={-half / 25} width={half / 4.5} height={half / 12.500} rx={half / 60} fill="#fff" fillOpacity={0.92} />
                  <text textAnchor="middle" dominantBaseline="central" fontSize={half / 18} fontWeight={600} fill="#10242b">
                    {len.toFixed(1).replace('.', ',')} m
                  </text>
                </g>
                <circle cx={c[0]} cy={-c[1]} r={half / 34} fill="#fff" stroke="#0a5156" strokeWidth={half / 110} style={{ cursor: 'move' }} onPointerDown={(e) => start(e, { kind: 'corner', ids: [String(i)], before: [{ id: String(i), x: c[0], y: c[1] }] })} />
              </g>
            );
          })}
        <g transform={`translate(${cx + half * 0.9} ${-cy - half * 0.84})`} pointerEvents="none">
          <path d={`M0 ${-half / 11} L${half / 34} ${half / 34} L0 ${half / 90} L${-half / 34} ${half / 34}Z`} fill="#0a5156" />
          <text y={half / 11} textAnchor="middle" fontSize={half / 18} fontWeight={700} fill="#0a5156">
            N
          </text>
        </g>
        <g transform={`translate(${cx - half * 0.95} ${-cy + half * 0.93})`} pointerEvents="none">
          <path d={`M0 ${-half / 60}V0H${step}V${-half / 60}`} fill="none" stroke="#10242b" strokeWidth={half / 250} />
          <text x={step / 2} y={-half / 35} textAnchor="middle" fontSize={half / 22} fill="#10242b">
            {step} m
          </text>
        </g>
      </svg>
      {aerial && <Credit text={aerial.attribution} />}
      <div className="absolute right-3 bottom-24 grid overflow-hidden rounded-lg border border-line bg-white">
        <button type="button" className="grid size-10 cursor-pointer place-items-center hover:bg-petrol-50" aria-label={t('Vergrößern', 'Zoom in')} onClick={() => setZoom(Math.min(8, zoom * 1.35))}>
          <Plus className="size-5" aria-hidden />
        </button>
        <button type="button" className="grid size-10 cursor-pointer place-items-center border-t border-line hover:bg-petrol-50" aria-label={t('Verkleinern', 'Zoom out')} onClick={() => setZoom(Math.max(0.3, zoom / 1.35))}>
          <Minus className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
