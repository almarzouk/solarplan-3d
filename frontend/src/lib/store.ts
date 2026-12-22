import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { rectangle } from './geometry';
import type { Design, Module, Vec2 } from './types';

export type Tool = 'select' | 'draw' | 'window' | 'chimney' | 'blocked' | 'add';
export type View = '3d' | 'top' | 'list';
export type Selection = { type: 'module'; ids: string[] } | { type: 'face' | 'roof_obstacle' | 'tree' | 'box'; id: string } | null;

export const emptyDesign = (): Design => ({
  segment: 'home',
  location: { lat: 50.735, lon: 7.1, label: '', state: 'NW' },
  building: { source: 'manual', footprint: rectangle(11, 9, 180), roof: 'gable', eave_height: 5.5, pitch: 38, azimuth: 180, party_edges: [] },
  roof_obstacles: [],
  trees: [],
  boxes: [],
  module_type: 'SP-450',
  areas: [],
  modules: [],
  demand: {
    kind: 'household',
    annual_kwh: 4000,
    hours: { weekdays: [0, 1, 2, 3, 4], start: 7, end: 17, base_share: 0.25 },
    meter_id: null,
    heat_pump: null,
    car: null,
  },
  battery_kwh: 10,
  price_ct: 33,
  price_increase: 0,
  commissioning: '2027-03-01',
  controllable: false,
});

interface State {
  design: Design;
  past: Design[];
  future: Design[];
  /** Where the draft came from: a saved design of the customer, or the order a planner is reviewing. */
  savedAs: { id: string; name: string; order?: boolean } | null;
  step: number;
  view: View;
  tool: Tool;
  selection: Selection;
  draft: { face: string; points: Vec2[] } | null;
  sun: { day: number; hour: number };
  /** Change the design. Consecutive changes with the same tag count as one undo step (sliders, dragging). */
  change: (fn: (d: Design) => Design, tag?: string) => void;
  undo: () => void;
  redo: () => void;
  load: (d: Design, savedAs?: State['savedAs']) => void;
  set: (patch: Partial<Pick<State, 'step' | 'view' | 'tool' | 'selection' | 'draft' | 'sun' | 'savedAs'>>) => void;
}

let lastTag: string | undefined;
let lastAt = 0;
let drags = 0;
/** One undo step per drag. */
export const dragTag = () => `drag${++drags}`;

export const useDesigner = create<State>()(
  persist(
    (set) => ({
  design: emptyDesign(),
  past: [],
  future: [],
  savedAs: null,
  step: 0,
  view: '3d',
  tool: 'select',
  selection: null,
  draft: null,
  sun: { day: 134, hour: 15.5 },
  change: (fn, tag) =>
    set((s) => {
      const design = fn(s.design);
      if (design === s.design) return s;
      const now = Date.now();
      const merge = tag !== undefined && tag === lastTag && now - lastAt < 1200;
      lastTag = tag;
      lastAt = now;
      return { design, future: [], past: merge ? s.past : [...s.past.slice(-79), s.design] };
    }),
  undo: () =>
    set((s) => {
      lastTag = undefined;
      return s.past.length ? { design: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.design, ...s.future], selection: null } : s;
    }),
  redo: () =>
    set((s) => {
      lastTag = undefined;
      return s.future.length ? { design: s.future[0], future: s.future.slice(1), past: [...s.past, s.design], selection: null } : s;
    }),
  load: (design, savedAs = null) =>
    set({ design: { ...emptyDesign(), ...design }, past: [], future: [], savedAs, step: 0, tool: 'select', selection: null, draft: null }),
  set: (patch) => set(patch),
    }),
    {
      name: 'sp-draft-1',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ design: s.design, savedAs: s.savedAs }),
      skipHydration: true,
    },
  ),
);

export const nextId = (prefix: string, items: { id: string }[]) => {
  let n = items.length + 1;
  while (items.some((i) => i.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** A new building shape makes old positions on the roof meaningless. */
export const clearRoof = (d: Design): Design => ({ ...d, modules: [], areas: [], roof_obstacles: [] });

/** Home and business start with a typical building, its usual consumption and price. */
export function withSegment(d: Design, segment: Design['segment']): Design {
  if (d.segment === segment) return d;
  const business = segment === 'business';
  return clearRoof({
    ...d,
    segment,
    building: business ? { source: 'manual', footprint: rectangle(32, 18, 180), roof: 'flat', eave_height: 7, pitch: 0, azimuth: 180, party_edges: [] } : emptyDesign().building,
    demand: { ...d.demand, kind: business ? 'business' : 'household', annual_kwh: business ? 45000 : 4000, meter_id: null, heat_pump: null, car: null },
    battery_kwh: business ? 0 : 10,
    price_ct: business ? 23 : 33,
  });
}

export const patchModules = (d: Design, ids: string[], fn: (m: Module) => Module): Design => ({
  ...d,
  modules: d.modules.map((m) => (ids.includes(m.id) ? fn(m) : m)),
});
