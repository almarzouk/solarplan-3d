'use client';

import { Building2, Home } from 'lucide-react';
import { useState } from 'react';
import { compass, rectangle, rectangleSize, round2 } from '@/lib/geometry';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { PLACES } from '@/lib/places';
import { clearRoof, useDesigner } from '@/lib/store';
import type { Config, Design, ManualBuilding, OfficialBuilding, RoofType, Vec2 } from '@/lib/types';
import { Button, Check, Choice, NumberField, SelectField, Slider } from '../ui';
import { SitePicker } from './site-picker';

const roofIcon: Record<RoofType, string> = {
  gable: 'M3 21V13L16 5l13 8v8zM3 13h26',
  hip: 'M3 21v-7l7-7h12l7 7v7zM3 14h26',
  mono: 'M3 21v-6L29 7v14zM3 15h0',
  flat: 'M3 21V10h26v11zM2 10h28',
};
const RoofIcon = ({ type }: { type: RoofType }) => (
  <svg viewBox="0 0 32 26" className="h-6 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
    <path d={roofIcon[type]} />
  </svg>
);

const house = (): ManualBuilding => ({ source: 'manual', footprint: rectangle(11, 9, 180), roof: 'gable', eave_height: 5.5, pitch: 38, azimuth: 180, party_edges: [] });
/** A measured building belongs to its place, so another place starts with a drawn one. */
const drawn = (d: Design): Design => (d.building.source === 'official' ? clearRoof({ ...d, building: house() }) : d);

export function StepBuilding({ config }: { config: Config }) {
  const { t } = useI18n();
  const { design, change } = useDesigner();
  const [exact, setExact] = useState(false);
  const b = design.building;

  const segment = (s: Design['segment']) =>
    change((d) => {
      if (d.segment === s) return d;
      const business = s === 'business';
      return clearRoof({
        ...d,
        segment: s,
        building: business
          ? { source: 'manual', footprint: rectangle(32, 18, 180), roof: 'flat', eave_height: 7, pitch: 0, azimuth: 180, party_edges: [] }
          : { source: 'manual', footprint: rectangle(11, 9, 180), roof: 'gable', eave_height: 5.5, pitch: 38, azimuth: 180, party_edges: [] },
        demand: { ...d.demand, kind: business ? 'business' : 'household', annual_kwh: business ? 45000 : 4000, meter_id: null, heat_pump: null, car: null },
        battery_kwh: business ? 0 : 10,
        price_ct: business ? 23 : 33,
      });
    });
  const place = PLACES.find((p) => p.lat === design.location.lat && p.lon === design.location.lon);
  const custom = exact || (!place && !design.location.label);

  return (
    <div className="grid gap-6">
      <Choice
        legend={t('Was möchten Sie planen?', 'What are you planning?')}
        value={design.segment}
        onChange={segment}
        options={[
          { value: 'home', label: t('Wohnhaus', 'Home'), icon: <Home className="size-5" aria-hidden /> },
          { value: 'business', label: t('Gewerbe', 'Business'), icon: <Building2 className="size-5" aria-hidden /> },
        ]}
      />
      <SitePicker />
      <div className="grid gap-3">
        <SelectField
          label={t('Oder Ort wählen', 'Or choose a place')}
          hint={t('Bestimmt Wetterdaten, Sonnenstand und Abstandsregeln.', 'Sets weather data, sun position and spacing rules.')}
          value={design.location.label && !place && !exact ? 'address' : custom ? 'custom' : place!.name}
          onChange={(e) => {
            if (e.target.value === 'address') return setExact(false);
            const p = PLACES.find((x) => x.name === e.target.value);
            setExact(!p);
            if (p) change((d) => ({ ...drawn(d), location: { lat: p.lat, lon: p.lon, label: p.name, state: p.state } }));
          }}
        >
          {design.location.label && !place && <option value="address">{design.location.label}</option>}
          {PLACES.map((p) => (
            <option key={p.name}>{p.name}</option>
          ))}
          <option value="custom">{t('Koordinaten eingeben', 'Enter coordinates')}</option>
        </SelectField>
        {custom && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField label={t('Breite', 'Latitude')} unit="°" min={47.2} max={55.1} step={0.01} value={design.location.lat} onChange={(lat) => change((d) => ({ ...drawn(d), location: { ...d.location, lat, label: '' } }), 'lat')} />
            <NumberField label={t('Länge', 'Longitude')} unit="°" min={5.8} max={15.1} step={0.01} value={design.location.lon} onChange={(lon) => change((d) => ({ ...drawn(d), location: { ...d.location, lon, label: '' } }), 'lon')} />
            <div className="col-span-2">
              <SelectField label={t('Bundesland', 'Federal state')} value={design.location.state} onChange={(e) => change((d) => ({ ...d, location: { ...d.location, state: e.target.value } }))}>
                {config.states.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>
        )}
      </div>

      {b.source === 'official' ? <OfficialShape b={b} /> : <ManualShape b={b} />}
      {design.modules.length > 0 && (
        <p className="text-sm text-muted">{t('Änderungen an Dachform oder Grundriss entfernen die platzierten Module. Mit „Rückgängig“ kommen sie zurück.', 'Changing the roof or outline removes placed modules. Undo brings them back.')}</p>
      )}
    </div>
  );
}

function OfficialShape({ b }: { b: OfficialBuilding }) {
  const { t, locale } = useI18n();
  const { change } = useDesigner();
  const patch = (p: Partial<OfficialBuilding>, tag: string) => change((d) => clearRoof({ ...d, building: { ...b, ...p } }), tag);
  return (
    <div className="grid gap-4 rounded-xl border border-petrol-600/30 bg-petrol-50 p-4">
      <div>
        <p className="font-semibold">{t('Ihr Gebäude aus dem amtlichen 3D-Modell', 'Your building from the official 3D model')}</p>
        <p className="mt-1 text-sm">{t('Dachflächen, Neigung und Nachbarhäuser sind übernommen. Gauben, Fenster und Schornsteine fehlen im Modell; ergänzen Sie sie im nächsten Schritt.', 'Roof areas, pitch and neighbouring houses are taken over. Dormers, windows and chimneys are missing in the model; add them in the next step.')}</p>
      </div>
      <Slider label={t('Höhe korrigieren', 'Correct the height')} min={-3} max={3} step={0.1} value={b.height_offset} show={`${b.height_offset > 0 ? '+' : ''}${num(b.height_offset, locale, 1)} m`} onChange={(height_offset) => patch({ height_offset }, 'offset')} />
      <Slider label={t('Dach steiler oder flacher', 'Steeper or flatter roof')} min={0.7} max={1.3} step={0.02} value={b.pitch_factor} show={`${Math.round(b.pitch_factor * 100)} %`} onChange={(pitch_factor) => patch({ pitch_factor }, 'factor')} />
      <Button variant="secondary" small onClick={() => change((d) => clearRoof({ ...d, building: house() }))}>
        {t('Stattdessen selbst zeichnen', 'Draw it myself instead')}
      </Button>
    </div>
  );
}

function ManualShape({ b }: { b: ManualBuilding }) {
  const { t, locale } = useI18n();
  const { change, view, set } = useDesigner();
  const size = rectangleSize(b.footprint);
  const building = (patch: Partial<ManualBuilding>, tag?: string) => change((d) => clearRoof({ ...d, building: { ...b, ...patch } }), tag);
  const roof = (r: RoofType) =>
    building({
      roof: r,
      pitch: r === 'flat' ? 0 : r === 'mono' ? Math.min(b.pitch || 12, 20) : b.pitch < 15 ? 35 : b.pitch,
      footprint: r === 'hip' && !size ? rectangle(11, 9, b.azimuth) : b.footprint,
    });

  return (
    <>
      <Choice
        legend={t('Dachform', 'Roof shape')}
        value={b.roof}
        onChange={roof}
        columns={4}
        options={(
          [
            ['gable', t('Sattel', 'Gable')],
            ['hip', t('Walm', 'Hip')],
            ['mono', t('Pult', 'Mono')],
            ['flat', t('Flach', 'Flat')],
          ] as [RoofType, string][]
        ).map(([value, label]) => ({ value, label, icon: <RoofIcon type={value} /> }))}
      />

      <div className="grid gap-4">
        {size ? (
          <div className="grid grid-cols-2 gap-3">
            <NumberField label={t('Länge der Traufe', 'Eave length')} unit="m" min={3} max={100} step={0.1} value={round2(size[0])} onChange={(l) => building({ footprint: rectangle(l, size[1], b.azimuth) }, 'len')} />
            <NumberField label={t('Breite', 'Width')} unit="m" min={3} max={100} step={0.1} value={round2(size[1])} onChange={(w) => building({ footprint: rectangle(size[0], w, b.azimuth) }, 'wid')} />
          </div>
        ) : (
          <Button variant="secondary" small onClick={() => building({ footprint: rectangle(11, 9, b.azimuth) })}>
            {t('Wieder rechteckig beginnen', 'Start again with a rectangle')}
          </Button>
        )}
        <Slider
          label={b.roof === 'flat' ? t('Ausrichtung des Gebäudes', 'Building orientation') : t('Ausrichtung des Dachs', 'Roof orientation')}
          min={0}
          max={355}
          step={5}
          value={b.azimuth % 360}
          show={`${Math.round(b.azimuth)}° ${compass(b.azimuth, locale)}`}
          onChange={(azimuth) => building({ azimuth, footprint: size ? rectangle(size[0], size[1], azimuth) : b.footprint }, 'azi')}
        />
        {b.roof !== 'flat' && <Slider label={t('Dachneigung', 'Roof pitch')} min={5} max={65} value={b.pitch} show={`${Math.round(b.pitch)}°`} onChange={(pitch) => building({ pitch }, 'pitch')} />}
        <Slider label={t('Höhe bis zur Traufe', 'Height to the eave')} min={2} max={20} step={0.1} value={b.eave_height} show={`${num(b.eave_height, locale, 1)} m`} onChange={(eave_height) => change((d) => ({ ...d, building: { ...b, eave_height } }), 'eave')} />
      </div>

      <details className="rounded-xl border border-line p-3">
        <summary className="cursor-pointer text-sm font-semibold">{t('Grundriss frei anpassen', 'Adjust the outline freely')}</summary>
        <p className="mt-2 text-sm text-muted">
          {t('Ziehen Sie die Ecken in der Ansicht „Von oben“ oder geben Sie sie hier ein (Ost und Nord in Metern).', 'Drag the corners in the “From above” view or enter them here (east and north in metres).')}
        </p>
        {view !== 'top' && (
          <Button variant="ghost" small className="mt-1" onClick={() => set({ view: 'top' })}>
            {t('Ansicht von oben öffnen', 'Open the view from above')}
          </Button>
        )}
        <ol className="mt-3 grid gap-2">
          {b.footprint.map((c, i) => {
            const setCorner = (p: Vec2) => building({ footprint: b.footprint.map((x, k) => (k === i ? p : x)) }, `corner${i}`);
            const n = b.footprint[(i + 1) % b.footprint.length];
            return (
              <li key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <NumberField label={t(`Ecke ${i + 1} Ost`, `Corner ${i + 1} east`)} min={-100} max={100} step={0.1} value={c[0]} onChange={(x) => setCorner([x, c[1]])} />
                <NumberField label={t('Nord', 'North')} min={-100} max={100} step={0.1} value={c[1]} onChange={(y) => setCorner([c[0], y])} />
                <span className="flex gap-1">
                  <Button variant="secondary" className="px-3" disabled={b.footprint.length >= 16} aria-label={t(`Ecke nach Ecke ${i + 1} einfügen`, `Insert a corner after corner ${i + 1}`)} onClick={() => building({ roof: b.roof === 'hip' ? 'flat' : b.roof, footprint: b.footprint.toSpliced(i + 1, 0, [round2((c[0] + n[0]) / 2), round2((c[1] + n[1]) / 2)]), party_edges: [] })}>
                    +
                  </Button>
                  <Button variant="secondary" className="px-3" disabled={b.footprint.length <= 3} aria-label={t(`Ecke ${i + 1} entfernen`, `Remove corner ${i + 1}`)} onClick={() => building({ footprint: b.footprint.toSpliced(i, 1), party_edges: [] })}>
                    −
                  </Button>
                </span>
              </li>
            );
          })}
        </ol>
      </details>

      <details className="rounded-xl border border-line p-3">
        <summary className="cursor-pointer text-sm font-semibold">{t('Angebaute Nachbarhäuser (Brandwand)', 'Attached neighbours (party walls)')}</summary>
        <p className="mt-2 mb-1 text-sm text-muted">{t('An einer Brandwand ist ein größerer Abstand nötig.', 'A party wall needs a larger clearance.')}</p>
        {b.footprint.map((c, i) => {
          const n = b.footprint[(i + 1) % b.footprint.length];
          const [dx, dy] = [n[0] - c[0], n[1] - c[1]];
          const facing = (Math.atan2(dy, -dx) * 180) / Math.PI;
          return (
            <Check
              key={i}
              label={t(`Wand ${i + 1}: ${compass(facing, locale)}, ${num(Math.hypot(dx, dy), locale, 1)} m`, `Wall ${i + 1}: ${compass(facing, locale)}, ${num(Math.hypot(dx, dy), locale, 1)} m`)}
              checked={b.party_edges.includes(i)}
              onChange={(on) => change((d) => ({ ...d, building: { ...b, party_edges: on ? [...b.party_edges, i] : b.party_edges.filter((k) => k !== i) } }))}
            />
          );
        })}
      </details>
    </>
  );
}
