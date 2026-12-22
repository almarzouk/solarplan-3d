'use client';

import { Trash2 } from 'lucide-react';
import { compass, fits, type Size } from '@/lib/geometry';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { patchModules, useDesigner } from '@/lib/store';
import type { BuildingGeometry, Design, Module, Violation } from '@/lib/types';
import { Badge, Button, NumberField } from '../ui';
import { freeSpot, removeSelection } from './data';

export function useFaceName() {
  const { t, locale } = useI18n();
  return (f: { flat: boolean; azimuth: number; pitch: number } | undefined, id: string) =>
    !f ? id : f.flat ? t(`Flachdach ${id}`, `Flat roof ${id}`) : t(`Dachfläche ${id}, ${compass(f.azimuth, locale)}, ${Math.round(f.pitch)}°`, `Roof area ${id}, ${compass(f.azimuth, locale)}, ${Math.round(f.pitch)}°`);
}

/** The same design as text: everything the pointer can do in the pictures works here with the keyboard. */
export function ListView({ design, building, size, violations, clearance }: { design: Design; building: BuildingGeometry; size: Size; violations: Violation[]; clearance: number }) {
  const { t, locale } = useI18n();
  const { change, set } = useDesigner();
  const name = useFaceName();
  const bad = new Map(violations.map((v) => [v.id, v.code]));
  const reason: Record<Violation['code'], string> = {
    outside: t('Zu nah am Rand oder außerhalb', 'Too close to the edge or outside'),
    overlap: t('Überdeckt ein anderes Modul', 'Overlaps another module'),
    obstacle: t('Zu nah an einem Hindernis', 'Too close to an obstacle'),
    tilt_on_pitched: t('Aufständerung nur auf Flachdach', 'Tilted mounting on flat roofs only'),
    unknown_face: t('Dachfläche gibt es nicht mehr', 'Roof area no longer exists'),
  };
  const move = (id: string, patch: Partial<Module>) => change((d) => patchModules(d, [id], (m) => ({ ...m, ...patch })), `list-${id}`);
  return (
    <div className="absolute inset-0 overflow-auto bg-white px-4 pt-20 pb-10 sm:px-6">
      <h2 className="mb-2 text-3xl font-extrabold">{t('Entwurf als Liste', 'Design as a list')}</h2>
      <p className="mb-8 max-w-prose text-muted">
        {t(
          'Positionen gelten für die Modulmitte: nach rechts entlang der Traufe und nach oben zum First, in Metern.',
          'Positions refer to the module centre: to the right along the eave and up towards the ridge, in metres.',
        )}
      </p>
      {building.faces.map((f) => {
        const mods = design.modules.filter((m) => m.face === f.id);
        return (
          <section key={f.id} aria-labelledby={`face-${f.id}`} className="mb-10">
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <h3 id={`face-${f.id}`} className="text-lg font-bold">
                {name(f, f.id)}
              </h3>
              <span className="grow text-sm text-muted">
                {num(f.area, locale, 1)} m², {t('nutzbar', 'usable')} {num(f.usable_area ?? 0, locale, 1)} m², {t(`${mods.length} Module`, `${mods.length} modules`)}
              </span>
              <Button
                small
                variant="secondary"
                onClick={() => {
                  const m = freeSpot(f, design.modules, size, (x) => fits(f, x, design.modules, design.roof_obstacles, size, clearance));
                  if (m) change((d) => ({ ...d, modules: [...d.modules, m] }));
                }}
              >
                {t('Modul hinzufügen', 'Add module')}
              </Button>
            </div>
            {mods.length > 0 && (
              <ol className="grid gap-2">
                {mods.map((m, i) => (
                  <li key={m.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-x-3 gap-y-2 rounded-2xl bg-surface p-3 sm:grid-cols-[7rem_8rem_8rem_auto_1fr] sm:px-4">
                    <p className="self-center font-semibold max-sm:col-span-2">
                      {t('Modul', 'Module')} {i + 1}
                      {bad.has(m.id) && (
                        <span className="mt-1 block">
                          <Badge tone="danger">{reason[bad.get(m.id)!]}</Badge>
                        </span>
                      )}
                    </p>
                    <NumberField label={t('Rechts', 'Right')} unit="m" value={m.x} min={-250} max={250} step={0.1} onChange={(x) => move(m.id, { x })} />
                    <NumberField label={t('Hoch', 'Up')} unit="m" value={m.y} min={-250} max={250} step={0.1} onChange={(y) => move(m.id, { y })} />
                    <Button variant="secondary" onClick={() => move(m.id, { portrait: !m.portrait })}>
                      {m.portrait ? t('Hochkant', 'Portrait') : t('Quer', 'Landscape')}
                    </Button>
                    <Button
                      variant="ghost"
                      className="justify-self-end max-sm:col-start-3 max-sm:row-start-1"
                      aria-label={t(`Modul ${i + 1} entfernen`, `Remove module ${i + 1}`)}
                      onClick={() => {
                        set({ selection: { type: 'module', ids: [m.id] } });
                        removeSelection();
                      }}
                    >
                      <Trash2 className="size-5" aria-hidden />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}
