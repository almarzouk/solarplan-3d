'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { inside, moduleSize, round2, type Size } from '@/lib/geometry';
import { nextId, useDesigner } from '@/lib/store';
import type { Area, Check, Config, Design, Face, Module, Vec2 } from '@/lib/types';

export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api<Config>('/designer/config'), staleTime: 600_000 });

export function useDebounced<V>(value: V, ms: number): V {
  const [v, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Only what changes geometry, rules or price; sliders for consumption do not trigger a new check. */
const checked = (d: Design): Design => ({
  ...d,
  areas: [],
  demand: { kind: 'household', annual_kwh: 4000, hours: d.demand.hours, meter_id: null, heat_pump: null, car: null },
  price_ct: 33,
  price_increase: 0,
  trees: [],
  boxes: [],
});

export function useCheck(design: Design, wait = 220) {
  const body = useMemo(() => JSON.stringify(checked(design)), [design]);
  const late = useDebounced(body, wait);
  const q = useQuery({
    queryKey: ['check', late],
    queryFn: ({ signal }) => api<Check>('/designer/check', { body: JSON.parse(late), signal }),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 60_000,
  });
  return { check: q.data, error: q.error, stale: late !== body || q.isFetching, retry: () => void q.refetch() };
}

export function useModuleSize(config: Config | undefined, code: string): Size {
  return useMemo(() => {
    const item = config?.catalog.find((c) => c.code === code);
    return { width: item?.width ?? 1.134, height: item?.height ?? 1.762 };
  }, [config, code]);
}

export interface FillOptions {
  max_modules?: number;
  target_kwh?: number;
}

/** Everything a click on the roof can do, shared by the 3D view, the top view and the list. */
export function useRoofActions(size: Size) {
  const change = useDesigner((s) => s.change);
  const set = useDesigner((s) => s.set);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<{ placed: number; atLimit: boolean } | null>(null);

  const fill = useCallback(
    async (area: Area, options: FillOptions = {}) => {
      setBusy(true);
      setError(null);
      setMessage(null);
      try {
        const design = useDesigner.getState().design;
        const got = await api<{ modules: Module[]; limited: boolean }>('/designer/fill', { body: { design, area, ...options } });
        change((d) => ({
          ...d,
          areas: got.modules.length ? [...d.areas.filter((a) => a.id !== area.id), area] : d.areas.filter((a) => a.id !== area.id),
          modules: [...d.modules.filter((m) => m.area !== area.id), ...got.modules],
        }));
        // The planner ends at 100 kWp, although a hall has room for more.
        setMessage({ placed: got.modules.length, atLimit: got.limited && !options.max_modules && !options.target_kwh });
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
    [change],
  );

  const newArea = useCallback((face: Face, patch: Partial<Area> = {}): Area => {
    const { areas } = useDesigner.getState().design;
    return { id: nextId('A', areas), face: face.id, polygon: null, mode: 'flush', orientation: 'auto', tilt: 13, row_gap: null, align: 'building', ...patch };
  }, []);

  const clickFace = useCallback(
    (face: Face, [x, y]: Vec2) => {
      const { tool, draft, design } = useDesigner.getState();
      x = round2(x);
      y = round2(y);
      if (tool === 'select') return set({ selection: { type: 'face', id: face.id } });
      if (tool === 'draw') {
        const points: Vec2[] = draft?.face === face.id ? [...draft.points, [x, y]] : [[x, y]];
        return set({ draft: { face: face.id, points: points.slice(0, 24) }, selection: { type: 'face', id: face.id } });
      }
      if (tool === 'add') {
        const same = design.modules.find((m) => m.face === face.id);
        const id = nextId('M', design.modules);
        const m: Module = { id, face: face.id, x, y, rot: same?.rot ?? 0, portrait: same?.portrait ?? true, tilt: same?.tilt ?? 0, area: null };
        change((d) => ({ ...d, modules: [...d.modules, m] }));
        return set({ selection: { type: 'module', ids: [id] }, tool: 'select' });
      }
      const dims = { window: [0.78, 1.18, 0], chimney: [0.6, 0.6, 1.2], blocked: [1.5, 1.5, 0] }[tool];
      const id = nextId('O', design.roof_obstacles);
      change((d) => ({ ...d, roof_obstacles: [...d.roof_obstacles, { id, face: face.id, kind: tool, x, y, w: dims[0], h: dims[1], height: dims[2] }] }));
      set({ selection: { type: 'roof_obstacle', id }, tool: 'select' });
    },
    [change, set],
  );

  return { fill, newArea, clickFace, busy, error, message, clearError: () => setError(null), size };
}
export type RoofActions = ReturnType<typeof useRoofActions>;

export function removeSelection() {
  const { selection, change, set } = useDesigner.getState();
  if (!selection || selection.type === 'face') return;
  change((d) => {
    if (selection.type === 'module') {
      const modules = d.modules.filter((m) => !selection.ids.includes(m.id));
      return { ...d, modules, areas: d.areas.filter((a) => modules.some((m) => m.area === a.id)) };
    }
    const key = ({ roof_obstacle: 'roof_obstacles', tree: 'trees', box: 'boxes' } as const)[selection.type as 'roof_obstacle' | 'tree' | 'box'];
    return { ...d, [key]: (d[key] as { id: string }[]).filter((i) => i.id !== selection.id) };
  });
  set({ selection: null });
}

export function nudgeSelection(dx: number, dy: number) {
  const { selection, change } = useDesigner.getState();
  if (!selection || selection.type === 'face') return;
  const move = <I extends { id: string; x: number; y: number }>(items: I[], ids: string[]) =>
    items.map((i) => (ids.includes(i.id) ? { ...i, x: i.x + dx, y: i.y + dy } : i));
  change((d) => {
    if (selection.type === 'module') return { ...d, modules: move(d.modules, selection.ids) };
    if (selection.type === 'roof_obstacle') return { ...d, roof_obstacles: move(d.roof_obstacles, [selection.id]) };
    if (selection.type === 'tree') return { ...d, trees: move(d.trees, [selection.id]) };
    return { ...d, boxes: move(d.boxes, [selection.id]) };
  }, 'nudge');
}

/** Turn each module by 90 degrees; on tilted mounts the long side changes instead, because the row direction is fixed. */
export function rotateSelection() {
  const { selection, change } = useDesigner.getState();
  if (selection?.type !== 'module') return;
  change((d) => ({ ...d, modules: d.modules.map((m) => (selection.ids.includes(m.id) ? { ...m, portrait: !m.portrait } : m)) }));
}

/** Free spot next to the last module, for adding modules without a mouse. */
export function freeSpot(face: Face, modules: Module[], size: Size, ok: (m: Module) => boolean): Module | null {
  const ref = [...modules].reverse().find((m) => m.face === face.id);
  const base: Module = { id: nextId('M', modules), face: face.id, x: 0, y: 0, rot: ref?.rot ?? 0, portrait: ref?.portrait ?? true, tilt: ref?.tilt ?? 0, area: null };
  const [w, h] = moduleSize(base, size);
  const xs = face.outline.map((p) => p[0]);
  const ys = face.outline.map((p) => p[1]);
  const x0 = ref ? ref.x - Math.ceil((ref.x - Math.min(...xs)) / (w + 0.02)) * (w + 0.02) : Math.min(...xs) + 0.31 + w / 2;
  const y0 = ref ? ref.y - Math.ceil((ref.y - Math.min(...ys)) / (h + 0.02)) * (h + 0.02) : Math.min(...ys) + 0.31 + h / 2;
  for (let y = y0; y < Math.max(...ys); y += h + 0.02)
    for (let x = x0; x < Math.max(...xs); x += w + 0.02) {
      const m = { ...base, x: round2(x), y: round2(y) };
      if (inside([m.x, m.y], face.outline) && ok(m)) return m;
    }
  return null;
}
