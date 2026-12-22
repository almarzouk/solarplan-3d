'use client';

import { PencilRuler, Plus, RectangleVertical, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useDesigner } from '@/lib/store';
import type { Area, BuildingGeometry, Config, Face } from '@/lib/types';
import { Button, Check as CheckBox, Choice, ErrorNotice, NumberField, SelectField } from '../ui';
import { removeSelection, rotateSelection, type RoofActions } from './data';
import { useFaceName } from './list-view';

type Goal = 'max' | 'count' | 'kwh';

export function StepModules({ config, building, actions }: { config: Config; building: BuildingGeometry; actions: RoofActions }) {
  const { t, locale } = useI18n();
  const { design, change, tool, set, selection, draft } = useDesigner();
  const name = useFaceName();
  const [goal, setGoal] = useState<Goal>('max');
  const [count, setCount] = useState(12);
  const [kwh, setKwh] = useState(design.demand.annual_kwh);
  const [flatMode, setFlatMode] = useState<Area['mode']>('south');
  const [orientation, setOrientation] = useState<Area['orientation']>('auto');
  const [tilt, setTilt] = useState(13);
  const [autoGap, setAutoGap] = useState(true);
  const [gap, setGap] = useState(0.6);
  const [compassAligned, setCompassAligned] = useState(false);

  const options = goal === 'max' ? {} : goal === 'count' ? { max_modules: count } : { target_kwh: kwh };
  const patch = (f: Face): Partial<Area> =>
    f.flat && flatMode !== 'flush'
      ? { mode: flatMode, orientation: orientation === 'auto' ? 'landscape' : orientation, tilt, row_gap: autoGap ? null : gap, align: compassAligned ? 'compass' : 'building' }
      : { mode: 'flush', orientation };
  /** A whole face is one area, so filling it again replaces the earlier modules. */
  const fillFace = (f: Face) => {
    const old = design.areas.find((a) => a.face === f.id && !a.polygon);
    void actions.fill({ ...actions.newArea(f, patch(f)), ...(old ? { id: old.id } : {}) }, options);
  };
  const finishDrawing = () => {
    const f = building.faces.find((x) => x.id === draft?.face);
    if (!f || !draft || draft.points.length < 3) return;
    set({ draft: null, tool: 'select' });
    void actions.fill(actions.newArea(f, { ...patch(f), polygon: draft.points }), options);
  };
  const hasFlat = building.faces.some((f) => f.flat);
  const picked = selection?.type === 'module' ? selection.ids : [];
  const modules = config.catalog.filter((c) => c.kind === 'module');

  return (
    <div className="grid gap-6">
      <SelectField label={t('Modul', 'Module')} value={design.module_type} onChange={(e) => change((d) => ({ ...d, module_type: e.target.value }))}>
        {modules.map((m) => (
          <option key={m.code} value={m.code}>
            {m.name}, {num((m.width ?? 0) * 100, locale, 1)} × {num((m.height ?? 0) * 100, locale, 1)} cm
          </option>
        ))}
      </SelectField>

      <div className="grid gap-3">
        <Choice
          legend={t('Wie viel belegen?', 'How much to fill?')}
          value={goal}
          onChange={setGoal}
          options={[
            { value: 'max', label: t('Maximal', 'Maximum') },
            { value: 'count', label: t('Anzahl', 'Number') },
            { value: 'kwh', label: t('Jahresziel', 'Yearly goal') },
          ]}
        />
        {goal === 'count' && <NumberField label={t('Module je Fläche', 'Modules per area')} min={1} max={400} value={count} onChange={(v) => setCount(Math.round(v))} />}
        {goal === 'kwh' && <NumberField label={t('Gewünschter Ertrag im Jahr', 'Desired yearly yield')} unit="kWh" min={100} max={120000} step={100} value={kwh} onChange={setKwh} hint={t('Grobe Vorauswahl. Den genauen Wert zeigt die Berechnung.', 'A rough pre-selection. The calculation shows the exact figure.')} />}
      </div>

      {hasFlat && (
        <div className="grid gap-3 rounded-xl border border-line p-3">
          <Choice
            legend={t('Aufständerung auf dem Flachdach', 'Mounting on the flat roof')}
            value={flatMode}
            onChange={setFlatMode}
            options={[
              { value: 'south', label: t('Süd', 'South') },
              { value: 'eastwest', label: t('Ost-West', 'East-west') },
              { value: 'flush', label: t('Flach', 'Flat') },
            ]}
          />
          {flatMode !== 'flush' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <NumberField label={t('Neigung', 'Tilt')} unit="°" min={5} max={35} value={tilt} onChange={setTilt} />
                {!autoGap && <NumberField label={t('Reihenabstand', 'Row gap')} unit="m" min={0} max={5} step={0.05} value={gap} onChange={setGap} />}
              </div>
              <CheckBox label={t('Reihenabstand automatisch', 'Automatic row gap')} hint={flatMode === 'south' ? t('So groß, dass sich die Reihen am 21. Dezember mittags nicht verschatten.', 'Large enough that rows do not shade each other at noon on 21 December.') : undefined} checked={autoGap} onChange={setAutoGap} />
              <CheckBox label={t('Genau nach Himmelsrichtung drehen', 'Align to true compass direction')} hint={t('Sonst parallel zur Gebäudekante.', 'Otherwise parallel to the building edge.')} checked={compassAligned} onChange={setCompassAligned} />
            </>
          )}
        </div>
      )}
      <Choice
        legend={t('Lage der Module', 'Module orientation')}
        value={orientation}
        onChange={setOrientation}
        options={[
          { value: 'auto', label: t('Beste', 'Best') },
          { value: 'portrait', label: t('Hochkant', 'Portrait') },
          { value: 'landscape', label: t('Quer', 'Landscape') },
        ]}
      />

      <section className="grid gap-2" aria-label={t('Dachflächen', 'Roof areas')}>
        <h3 className="text-sm font-semibold">{t('Dachflächen', 'Roof areas')}</h3>
        <ul className="grid gap-2">
          {building.faces.map((f) => {
            const n = design.modules.filter((m) => m.face === f.id).length;
            const on = selection?.type === 'face' && selection.id === f.id;
            return (
              <li key={f.id} className={`grid gap-2 rounded-xl border p-3 ${on ? 'border-petrol-600 bg-petrol-50' : 'border-line'}`}>
                <button type="button" className="cursor-pointer text-left" aria-pressed={on} onClick={() => set({ selection: { type: 'face', id: f.id }, tool: 'select' })}>
                  <span className="block font-semibold">{name(f, f.id)}</span>
                  <span className="text-sm text-muted">
                    {num(f.usable_area ?? 0, locale)} {t('von', 'of')} {num(f.area, locale)} m² {t('nutzbar', 'usable')}
                    {n > 0 && `, ${t(`${n} Module`, `${n} modules`)}`}
                  </span>
                </button>
                <div className="flex gap-2">
                  <Button small busy={actions.busy} onClick={() => fillFace(f)} aria-label={t(`${name(f, f.id)} belegen`, `Fill ${name(f, f.id)}`)}>
                    {t('Belegen', 'Fill')}
                  </Button>
                  {n > 0 && (
                    <Button small variant="ghost" onClick={() => change((d) => ({ ...d, modules: d.modules.filter((m) => m.face !== f.id), areas: d.areas.filter((a) => a.face !== f.id) }))}>
                      {t('Leeren', 'Clear')}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {actions.message !== null && !actions.busy && (
          <p role="status" className="text-sm font-medium text-petrol-700">
            {actions.message ? t(`${actions.message} Module platziert.`, `${actions.message} modules placed.`) : t('Auf dieser Fläche ist kein Platz für ein Modul.', 'There is no room for a module on this area.')}
          </p>
        )}
        {!!actions.error && <ErrorNotice error={actions.error} />}
      </section>

      <section className="grid gap-2">
        <div className="grid grid-cols-2 gap-2">
          <Button variant={tool === 'draw' ? 'sun' : 'secondary'} aria-pressed={tool === 'draw'} onClick={() => set({ tool: tool === 'draw' ? 'select' : 'draw', draft: null })}>
            <PencilRuler className="size-5" aria-hidden /> {t('Fläche zeichnen', 'Draw area')}
          </Button>
          <Button variant={tool === 'add' ? 'sun' : 'secondary'} aria-pressed={tool === 'add'} onClick={() => set({ tool: tool === 'add' ? 'select' : 'add' })}>
            <Plus className="size-5" aria-hidden /> {t('Einzelmodul', 'Single module')}
          </Button>
        </div>
        {tool === 'add' && <p className="text-sm text-muted">{t('Klicken Sie auf die Stelle im Dach.', 'Click the spot on the roof.')}</p>}
        {tool === 'draw' && (
          <div className="grid gap-2 rounded-xl bg-sun-soft p-3 text-sm">
            <p>{t('Klicken Sie die Ecken der Fläche auf dem Dach an. Ab drei Ecken können Sie belegen.', 'Click the corners of the area on the roof. From three corners you can fill it.')}</p>
            {draft && draft.points.length > 0 && <DraftSize />}
            <div className="flex gap-2">
              <Button small disabled={!draft || draft.points.length < 3} onClick={finishDrawing}>
                {t('Fläche belegen', 'Fill area')}
              </Button>
              <Button small variant="secondary" disabled={!draft} onClick={() => set({ draft: draft && draft.points.length > 1 ? { ...draft, points: draft.points.slice(0, -1) } : null })}>
                {t('Letzte Ecke zurück', 'Undo last corner')}
              </Button>
            </div>
          </div>
        )}
      </section>

      {picked.length > 0 && (
        <section className="grid gap-2 rounded-xl border border-petrol-600 bg-petrol-50 p-3">
          <h3 className="text-sm font-semibold">{picked.length === 1 ? t('1 Modul ausgewählt', '1 module selected') : t(`${picked.length} Module ausgewählt`, `${picked.length} modules selected`)}</h3>
          <div className="flex flex-wrap gap-2">
            <Button small variant="secondary" onClick={rotateSelection}>
              <RotateCw className="size-4" aria-hidden /> {t('Drehen', 'Rotate')}
            </Button>
            <Button small variant="secondary" onClick={() => set({ selection: { type: 'module', ids: design.modules.filter((m) => design.modules.some((x) => picked.includes(x.id) && x.face === m.face)).map((m) => m.id) } })}>
              <RectangleVertical className="size-4" aria-hidden /> {t('Alle dieser Fläche', 'All on this area')}
            </Button>
            <Button small variant="danger" onClick={removeSelection}>
              <Trash2 className="size-4" aria-hidden /> {t('Löschen', 'Delete')}
            </Button>
          </div>
          <p className="text-sm text-muted">{t('Pfeiltasten verschieben um 10 cm, R dreht, Entf löscht. Umschalt + Klick wählt mehrere.', 'Arrow keys move by 10 cm, R rotates, Del deletes. Shift + click selects several.')}</p>
        </section>
      )}
    </div>
  );
}

function DraftSize() {
  const { t, locale } = useI18n();
  const pts = useDesigner((s) => s.draft)?.points ?? [];
  const sides = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const area = Math.abs(pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0)) / 2;
  return (
    <p className="tabular font-semibold">
      {t(`${pts.length} Ecken`, `${pts.length} corners`)}
      {sides.length > 0 && `, ${t('letzte Seite', 'last side')} ${num(sides[sides.length - 1], locale, 2)} m`}
      {pts.length > 2 && `, ${num(area, locale, 1)} m²`}
    </p>
  );
}
