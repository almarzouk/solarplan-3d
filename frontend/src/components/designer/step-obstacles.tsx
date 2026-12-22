'use client';

import clsx from 'clsx';
import { Building, ChevronDown, Square, Trash2, TreeDeciduous } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { nextId, useDesigner, type Selection, type Tool } from '@/lib/store';
import type { Box, BuildingGeometry, RoofObstacle, Tree } from '@/lib/types';
import { Button, NumberField, SelectField, tile } from '../ui';
import { removeSelection } from './data';
import { useFaceName } from './list-view';

const Chimney = () => (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path d="M2 14 12 6l10 8M15 8V3h4v8" />
  </svg>
);
const Window = () => (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path d="M7 4h13l-3 16H4zM5.500 12h13" />
  </svg>
);

export function StepObstacles({ building }: { building: BuildingGeometry }) {
  const { t } = useI18n();
  const { design, change, tool, set, selection } = useDesigner();
  const name = useFaceName();
  const south = Math.min(...building.footprint.map((p) => p[1]));
  const east = Math.max(...building.footprint.map((p) => p[0]));
  const tools: [Tool, string, ReactNode][] = [
    ['window', t('Dachfenster', 'Roof window'), <Window key="w" />],
    ['chimney', t('Schornstein', 'Chimney'), <Chimney key="c" />],
    ['blocked', t('Gesperrte Fläche', 'Blocked area'), <Square key="b" className="size-5" aria-hidden />],
  ];
  const addTree = () => {
    const tree: Tree = { id: nextId('T', design.trees), x: -3 + design.trees.length * 4, y: south - 7, height: 8, radius: 2.2 };
    change((d) => ({ ...d, trees: [...d.trees, tree] }));
    set({ selection: { type: 'tree', id: tree.id }, tool: 'select' });
  };
  const addBox = () => {
    const box: Box = { id: nextId('N', design.boxes), x: east + 9 + design.boxes.length * 11, y: 0, w: 9, d: 9, height: 7, rot: 0 };
    change((d) => ({ ...d, boxes: [...d.boxes, box] }));
    set({ selection: { type: 'box', id: box.id }, tool: 'select' });
  };
  /** Keyboard way: put the item in the middle of a chosen roof area. */
  const addOnFace = (faceId: string, kind: RoofObstacle['kind']) => {
    const f = building.faces.find((x) => x.id === faceId);
    if (!f) return;
    const id = nextId('O', design.roof_obstacles);
    const mid = [0, 1].map((k) => f.outline.reduce((a, p) => a + p[k], 0) / f.outline.length);
    const dims = { window: [0.78, 1.18, 0], chimney: [0.6, 0.6, 1.2], blocked: [1.5, 1.5, 0] }[kind];
    change((d) => ({ ...d, roof_obstacles: [...d.roof_obstacles, { id, face: f.id, kind, x: Math.round(mid[0] * 10) / 10, y: Math.round(mid[1] * 10) / 10, w: dims[0], h: dims[1], height: dims[2] }] }));
    set({ selection: { type: 'roof_obstacle', id }, tool: 'select' });
  };
  const select = (s: Selection) => set({ selection: s, tool: 'select' });
  const items = [
    ...design.roof_obstacles.map((o) => ({ type: 'roof_obstacle' as const, id: o.id, label: `${tools.find((x) => x[0] === o.kind)![1]} ${o.id}` })),
    ...design.trees.map((o) => ({ type: 'tree' as const, id: o.id, label: `${t('Baum', 'Tree')} ${o.id}` })),
    ...design.boxes.map((o) => ({ type: 'box' as const, id: o.id, label: `${t('Nachbargebäude', 'Neighbouring building')} ${o.id}` })),
  ];
  return (
    <div className="grid gap-7">
      <h2 className="text-3xl font-extrabold">{t('Was steht im Weg?', 'What is in the way?')}</h2>
      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">{t('Auf dem Dach', 'On the roof')}</h3>
        <div className="grid grid-cols-3 gap-2">
          {tools.map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tool === value}
              onClick={() => set({ tool: tool === value ? 'select' : value })}
              className={tile}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted" role="status">
          {['window', 'chimney', 'blocked'].includes(tool) ? t('Klicken Sie jetzt auf die Stelle im Dach.', 'Now click the spot on the roof.') : t('Auswählen, dann auf das Dach klicken. Zum Verschieben ziehen.', 'Choose one, then click the roof. Drag to move.')}
        </p>
        <SelectField
          label={t('Oder ohne Maus auf eine Dachfläche setzen', 'Or place on a roof area without a mouse')}
          value=""
          onChange={(e) => {
            const [face, kind] = e.target.value.split('|');
            addOnFace(face, kind as RoofObstacle['kind']);
          }}
        >
          <option value="">{t('Bitte wählen', 'Please choose')}</option>
          {building.faces.flatMap((f) =>
            tools.map(([kind, label]) => (
              <option key={f.id + kind} value={`${f.id}|${kind}`}>
                {label}: {name(f, f.id)}
              </option>
            )),
          )}
        </SelectField>
      </section>
      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">{t('In der Umgebung (wirft Schatten)', 'Around the house (casts shade)')}</h3>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={tile} onClick={addTree} disabled={design.trees.length >= 20}>
            <TreeDeciduous className="size-5" aria-hidden /> {t('Baum', 'Tree')}
          </button>
          <button type="button" className={tile} onClick={addBox} disabled={design.boxes.length >= 20}>
            <Building className="size-5" aria-hidden /> {t('Gebäude', 'Building')}
          </button>
        </div>
      </section>
      {items.length > 0 && (
        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">{t('Eingetragen', 'Added')}</h3>
          <ul className="grid gap-2">
            {items.map((i) => {
              const on = selection?.type === i.type && selection.id === i.id;
              return (
                <li key={i.type + i.id} className={clsx('rounded-2xl bg-surface', on && 'ring-2 ring-ink')}>
                  <button type="button" aria-expanded={on} onClick={() => select(on ? null : { type: i.type, id: i.id })} className="flex min-h-12 w-full cursor-pointer items-center justify-between rounded-2xl px-4 text-left text-sm font-semibold hover:bg-surface-2">
                    {i.label}
                    <ChevronDown className={clsx('size-4.5 transition-transform', on && 'rotate-180')} aria-hidden />
                  </button>
                  {on && <ItemForm type={i.type} id={i.id} />}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

type Limits = [string, number, number, number, string?];
export function ItemForm({ type, id }: { type: 'roof_obstacle' | 'tree' | 'box'; id: string }) {
  const { t } = useI18n();
  const { design, change } = useDesigner();
  const key = ({ roof_obstacle: 'roof_obstacles', tree: 'trees', box: 'boxes' } as const)[type];
  const item = (design[key] as (RoofObstacle | Tree | Box)[]).find((i) => i.id === id) as unknown as Record<string, number> | undefined;
  if (!item) return null;
  const roof = type === 'roof_obstacle';
  const fields: Record<string, Limits> = {
    x: [roof ? t('Rechts', 'Right') : t('Ost', 'East'), -200, 200, 0.1],
    y: [roof ? t('Hoch', 'Up') : t('Nord', 'North'), -200, 200, 0.1],
    ...(type === 'tree'
      ? { height: [t('Höhe', 'Height'), 1, 45, 0.5], radius: [t('Kronenradius', 'Crown radius'), 0.3, 15, 0.1] }
      : type === 'box'
        ? { w: [t('Länge', 'Length'), 1, 200, 0.5], d: [t('Breite', 'Width'), 1, 200, 0.5], height: [t('Höhe', 'Height'), 1, 120, 0.5], rot: [t('Drehung', 'Rotation'), -180, 180, 5, '°'] }
        : { w: [t('Breite', 'Width'), 0.1, 50, 0.1], h: [t('Länge', 'Length'), 0.1, 50, 0.1], ...((item as unknown as RoofObstacle).kind === 'window' ? {} : { height: [t('Höhe über Dach', 'Height above roof'), 0, 10, 0.1] }) }),
  } as Record<string, Limits>;
  return (
    <div className="grid grid-cols-2 gap-3 px-4 pt-1 pb-4">
      {Object.entries(fields).map(([k, [label, min, max, step, unit]]) => (
        <NumberField
          key={k}
          label={label}
          unit={unit ?? 'm'}
          min={min}
          max={max}
          step={step}
          value={item[k]}
          onChange={(v) => change((d) => ({ ...d, [key]: (d[key] as { id: string }[]).map((i) => (i.id === id ? { ...i, [k]: v } : i)) }), `${id}${k}`)}
        />
      ))}
      <Button variant="danger" small className="col-span-2" onClick={removeSelection}>
        <Trash2 className="size-4" aria-hidden /> {t('Entfernen', 'Remove')}
      </Button>
    </div>
  );
}
