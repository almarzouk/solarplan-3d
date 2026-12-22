'use client';

import { useMutation } from '@tanstack/react-query';
import { MapPin, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { clearRoof, useDesigner } from '@/lib/store';
import type { NearbyBuilding, Vec2 } from '@/lib/types';
import { Button, ErrorNotice, Loading, Notice, TextField } from '../ui';

interface Address {
  label: string;
  lat: number;
  lon: number;
  state: string;
  exact: boolean;
}
interface Nearby {
  covered: boolean;
  items: NearbyBuilding[];
  state?: string;
  attribution: string;
  licence_url: string;
}

const points = (p: Vec2[]) => p.map(([x, y]) => `${x},${-y}`).join(' ');

/** Find the own house: address, then a click on the official building model where one is available. */
export function SitePicker() {
  const { t, locale } = useI18n();
  const { design, change } = useDesigner();
  const [query, setQuery] = useState('');
  const [address, setAddress] = useState<Address | null>(null);
  const search = useMutation({ mutationFn: (q: string) => api<{ items: Address[] }>('/designer/address-search', { body: { query: q } }) });
  const nearby = useMutation({ mutationFn: (a: Address) => api<Nearby>('/designer/buildings', { body: { lat: a.lat, lon: a.lon } }) });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 4) return;
    setAddress(null);
    nearby.reset();
    search.mutate(query.trim());
  };
  const choose = (a: Address) => {
    setAddress(a);
    nearby.mutate(a);
    change((d) => {
      const location = { lat: a.lat, lon: a.lon, label: a.label, state: a.state || d.location.state };
      // A measured building stays at its place; a new address starts with a drawn one.
      return d.building.source === 'official' ? clearRoof({ ...d, location, building: { source: 'manual', footprint: [[-5.5, -4.5], [5.5, -4.5], [5.5, 4.5], [-5.5, 4.5]], roof: 'gable', eave_height: 5.5, pitch: 38, azimuth: 180, party_edges: [] } }) : { ...d, location };
    });
  };
  const pick = (b: NearbyBuilding) =>
    change((d) => {
      if (d.building.source === 'official' && d.building.id === b.id) return d;
      return {
        ...clearRoof(d),
        trees: [],
        boxes: [],
        location: { ...d.location, lat: b.lat, lon: b.lon, label: address?.label ?? d.location.label, state: nearby.data?.state ?? d.location.state },
        building: { source: 'official', id: b.id, height_offset: 0, pitch_factor: 1 },
      };
    });
  const chosen = design.building.source === 'official' ? design.building.id : null;
  const items = nearby.data?.items ?? [];

  return (
    <div className="grid gap-3">
      <form onSubmit={submit} className="grid grid-cols-[1fr_auto] items-end gap-2" role="search">
        <TextField label={t('Adresse suchen', 'Find an address')} value={query} maxLength={120} autoComplete="off" placeholder={t('Straße, Hausnummer, Ort', 'Street, number, town')} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" variant="secondary" busy={search.isPending} aria-label={t('Suchen', 'Search')}>
          {!search.isPending && <Search className="size-5" aria-hidden />}
        </Button>
      </form>
      {search.error && <ErrorNotice error={search.error} />}
      {search.data && !address && (
        <div className="grid gap-1.5" role="status">
          {search.data.items.length === 0 && <p className="text-sm">{t('Keine Adresse gefunden. Prüfen Sie die Schreibweise oder wählen Sie unten einen Ort.', 'No address found. Check the spelling or choose a place below.')}</p>}
          {search.data.items.map((a) => (
            <button key={`${a.lat}${a.lon}`} type="button" onClick={() => choose(a)} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-left text-sm font-semibold hover:border-petrol-600 hover:bg-petrol-50">
              <MapPin className="size-4 shrink-0 text-petrol-600" aria-hidden /> {a.label}
            </button>
          ))}
          <OsmCredit />
        </div>
      )}
      {address && (
        <div className="grid gap-3" aria-live="polite">
          <p className="flex items-center justify-between gap-2 text-sm font-semibold">
            <span>{address.label}</span>
            <Button variant="ghost" small onClick={() => setAddress(null)}>
              {t('Ändern', 'Change')}
            </Button>
          </p>
          {nearby.isPending && <Loading label={t('Gebäude werden gesucht …', 'Looking for buildings …')} />}
          {nearby.error && <ErrorNotice error={nearby.error} retry={() => nearby.mutate(address)} />}
          {nearby.data && !items.length && (
            <Notice title={t('Hier gibt es noch kein amtliches Gebäudemodell', 'No official building model here yet')}>
              {t('Echte Gebäude sind für Bonn und Heidelberg hinterlegt. Der Standort ist übernommen; zeichnen Sie Ihr Gebäude unten selbst.', 'Real buildings are available for Bonn and Heidelberg. The location is set; draw your building yourself below.')}
            </Notice>
          )}
          {items.length > 0 && (
            <>
              <p className="text-sm">{t('Klicken Sie auf Ihr Gebäude:', 'Click your building:')}</p>
              <svg viewBox="-46 -46 92 92" className="aspect-square w-full rounded-xl border border-line bg-[#eef2ea]" role="group" aria-label={t('Lageplan, Norden ist oben', 'Site plan, north is up')}>
                {items.map((b, i) => (
                  <g key={b.id} role="button" tabIndex={0} aria-pressed={chosen === b.id} aria-label={label(b, i)} className="group cursor-pointer outline-none" onClick={() => pick(b)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(b); } }}>
                    <polygon points={points(b.footprint)} strokeWidth={0.5} className="fill-[#c9cfcb] stroke-[#6b797e] group-hover:fill-[#a9d2d0] group-focus-visible:stroke-[#10242b] group-focus-visible:[stroke-width:1.2] group-aria-pressed:fill-[#0f6b70]" />
                    {b.roofs.map((r, k) => (
                      <polygon key={k} points={points(r)} fill="none" stroke="#6b797e" strokeWidth={0.15} pointerEvents="none" />
                    ))}
                  </g>
                ))}
                <circle r={1.1} fill="#d32f2f" stroke="#fff" strokeWidth={0.4} pointerEvents="none" />
              </svg>
              <p className="text-xs text-muted">
                {t('Gebäudemodell', 'Building model')} LoD2:{' '}
                <a href={nearby.data!.licence_url} target="_blank" rel="noreferrer" className="underline">
                  {nearby.data!.attribution}
                </a>
              </p>
              <OsmCredit />
            </>
          )}
        </div>
      )}
    </div>
  );

  function label(b: NearbyBuilding, i: number) {
    return t(`Gebäude ${i + 1}: ${num(b.height, locale, 1)} m hoch, ${num(b.distance, locale, 0)} m vom Adresspunkt`, `Building ${i + 1}: ${num(b.height, locale, 1)} m high, ${num(b.distance, locale, 0)} m from the address`);
  }
}

function OsmCredit() {
  const { t } = useI18n();
  return (
    <p className="text-xs text-muted">
      {t('Adresssuche', 'Address search')}: Nominatim, ©{' '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
        OpenStreetMap
      </a>
      {t('-Mitwirkende', ' contributors')}
    </p>
  );
}
