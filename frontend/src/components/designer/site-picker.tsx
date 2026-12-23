'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { MapPin, Search } from 'lucide-react';
import { useEffect, useEffectEvent, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { isHall, ringArea } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { clearRoof, emptyDesign, useDesigner } from '@/lib/store';
import type { Design, NearbyBuilding, Vec2 } from '@/lib/types';
import { Button, ErrorNotice, Loading, Notice, TextField } from '../ui';

interface Address {
  label: string;
  lat: number;
  lon: number;
  state: string;
  exact: boolean;
  /** Came with a link for a home or a company: the building there is taken without a click. */
  linked?: Design['segment'];
}
interface Nearby {
  status: 'ready' | 'loading' | 'outside' | 'unavailable';
  items: NearbyBuilding[];
  sources: { attribution: string; licence_url: string }[];
}

const points = (p: Vec2[]) => p.map(([x, y]) => `${x},${-y}`).join(' ');
const area = (b: NearbyBuilding) => ringArea(b.footprint);

/** Find the own house: address, then a click on the official building model where one is available. */
export function SitePicker() {
  const { t, locale } = useI18n();
  const { design, change } = useDesigner();
  const [query, setQuery] = useState('');
  const [address, setAddress] = useState<Address | null>(null);
  const search = useMutation({ mutationFn: (q: string) => api<{ items: Address[] }>('/designer/address-search', { body: { query: q } }) });
  const nearby = useQuery({
    queryKey: ['buildings', address?.lat, address?.lon],
    queryFn: ({ signal }) => api<Nearby>('/designer/buildings', { body: { lat: address?.lat, lon: address?.lon }, signal }),
    enabled: !!address,
    // The first visitor at a place waits until the data of the survey has arrived.
    refetchInterval: (q) => (q.state.data?.status === 'loading' ? 1500 : false),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 4) return;
    setAddress(null);
    search.mutate(query.trim());
  };
  const choose = (a: Address) => {
    setAddress(a);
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
        location: { ...d.location, lat: b.lat, lon: b.lon, label: address?.label ?? d.location.label, state: b.state },
        building: { source: 'official', id: b.id, height_offset: 0, pitch_factor: 1 },
      };
    });
  const chosen = design.building.source === 'official' ? design.building.id : null;
  const items = nearby.data?.items ?? [];

  // A link can bring the address along, for example in a letter to a company: /planer?gebaeude=halle#adresse=Musterweg 7, 53115 Bonn
  // Behind the # it stays in the browser and out of the server's log.
  const openLink = useEffectEvent(() => {
    const asked = new URLSearchParams(location.hash.slice(1)).get('adresse')?.trim().slice(0, 120);
    if (!asked) return;
    history.replaceState(null, '', location.pathname + location.search);
    setAddress(null);
    search.mutate(asked, {
      onSuccess: (found) => {
        setQuery(asked);
        const hit = found.items.find((a) => a.exact);
        if (!hit) return;
        const s = useDesigner.getState();
        if (s.savedAs) s.load(emptyDesign()); // a saved design stays as it is
        choose({ ...hit, linked: useDesigner.getState().design.segment });
      },
    });
  });
  useEffect(() => {
    const follow = () => openLink();
    follow();
    // Another link in the same tab only changes the part behind the #.
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const nearest = address?.linked ? items.find((b) => b.distance < 5) : undefined;
  // The address of a company often lies on a small office or porch in front of the hall. The link says that people work here, if the survey does not.
  const halls = address?.linked === 'business' && nearest && area(nearest) < 400 ? items.filter((b) => b.attached && area(b) > area(nearest) && isHall(area(b), b.height, b.use ?? 'work')) : [];
  const own = halls.sort((a, b) => area(b) - area(a))[0] ?? nearest;
  const takeOwn = useEffectEvent(() => own && pick(own));
  useEffect(() => void takeOwn(), [own?.id]);
  // The map shows 92 m, or a large hall at the address from corner to corner.
  const corners = items.filter((b) => b.distance < 5 || b === own).flatMap((b) => b.footprint.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) + 5));
  const zoom = Math.min(150, Math.max(46, ...corners)) / 46;

  return (
    <div className="grid gap-3">
      <form onSubmit={submit} className="grid grid-cols-[1fr_auto] items-end gap-2" role="search">
        <TextField label={t('Adresse suchen', 'Find an address')} value={query} maxLength={120} autoComplete="off" placeholder={t('Straße, Hausnummer, Ort', 'Street, number, town')} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" variant="dark" icon busy={search.isPending} aria-label={t('Suchen', 'Search')}>
          {!search.isPending && <Search className="size-5" aria-hidden />}
        </Button>
      </form>
      {search.error && <ErrorNotice error={search.error} />}
      {search.data && !address && (
        <div className="grid gap-1.5" role="status">
          {search.data.items.length === 0 && <p className="text-sm">{t('Keine Adresse gefunden. Prüfen Sie die Schreibweise oder wählen Sie unten einen Ort.', 'No address found. Check the spelling or choose a place below.')}</p>}
          {search.data.items.map((a) => (
            <button key={`${a.lat}${a.lon}`} type="button" onClick={() => choose(a)} className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-2xl bg-surface px-4 py-2 text-left text-sm font-semibold hover:bg-sun-soft">
              <MapPin className="size-4 shrink-0 text-ink" aria-hidden /> {a.label}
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
          {nearby.error && <ErrorNotice error={nearby.error} retry={() => void nearby.refetch()} />}
          {nearby.data?.status === 'loading' && <Loading className="py-10 text-sm" label={t('Die amtlichen Gebäudemodelle für diesen Ort werden geholt. Beim ersten Mal dauert das einige Sekunden.', 'Fetching the official building models for this place. The first time this takes a few seconds.')} />}
          {nearby.data?.status === 'ready' && !items.length && (
            <Notice title={t('An diesem Punkt steht im amtlichen Modell kein Gebäude', 'The official model has no building at this point')}>
              {t('Neubauten fehlen oft noch. Prüfen Sie die Hausnummer, oder zeichnen Sie Ihr Gebäude unten selbst. Der Standort ist übernommen.', 'New buildings are often still missing. Check the house number, or draw your building yourself below. The location is set.')}
            </Notice>
          )}
          {nearby.data?.status === 'outside' && (
            <Notice title={t('Hier gibt es noch kein amtliches Gebäudemodell', 'No official building model here yet')}>
              {t('Echte Gebäude gibt es für Nordrhein-Westfalen, Niedersachsen und Baden-Württemberg. Der Standort ist übernommen; zeichnen Sie Ihr Gebäude unten selbst.', 'Real buildings are available for North Rhine-Westphalia, Lower Saxony and Baden-Württemberg. The location is set; draw your building yourself below.')}
            </Notice>
          )}
          {nearby.data?.status === 'unavailable' && (
            <Notice tone="warn" title={t('Die amtlichen Gebäudemodelle sind gerade nicht erreichbar', 'The official building models cannot be reached right now')}>
              {t('Versuchen Sie es in ein paar Minuten noch einmal, oder zeichnen Sie Ihr Gebäude unten selbst. Der Standort ist übernommen.', 'Try again in a few minutes, or draw your building yourself below. The location is set.')}
            </Notice>
          )}
          {items.length > 0 && (
            <>
              <p className="text-sm">{t('Klicken Sie auf Ihr Gebäude:', 'Click your building:')}</p>
              <svg viewBox={[-46, -46, 92, 92].map((v) => v * zoom).join(' ')} className="aspect-square w-full rounded-2xl bg-[#dde6d1]" role="group" aria-label={t('Lageplan, Norden ist oben', 'Site plan, north is up')}>
                {items.map((b, i) => (
                  <g key={b.id} role="button" tabIndex={0} aria-pressed={chosen === b.id} aria-label={label(b, i)} className="group cursor-pointer outline-none" onClick={() => pick(b)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(b); } }}>
                    <polygon points={points(b.footprint)} strokeWidth={0.5 * zoom} className="fill-white stroke-[#7d8981] group-hover:fill-sun group-focus-visible:stroke-ink group-focus-visible:[stroke-width:1.2] group-aria-pressed:fill-ink" />
                    {b.roofs.map((r, k) => (
                      <polygon key={k} points={points(r)} fill="none" stroke="#7d8981" strokeWidth={0.15 * zoom} pointerEvents="none" />
                    ))}
                  </g>
                ))}
                <circle r={1.1 * zoom} fill="#d32f2f" stroke="#fff" strokeWidth={0.4 * zoom} pointerEvents="none" />
              </svg>
              {nearby.data?.sources.map((s) => (
                <p key={s.attribution} className="text-xs text-muted">
                  {t('Gebäudemodell', 'Building model')} LoD2:{' '}
                  <a href={s.licence_url} target="_blank" rel="noreferrer" className="underline">
                    {s.attribution}
                  </a>
                </p>
              ))}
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
