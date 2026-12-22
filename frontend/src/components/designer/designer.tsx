'use client';

import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Box as Cube, Calculator, List, Map as MapIcon, Redo2, Undo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { api } from '@/lib/api';
import { eur, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { DEFAULT_MODULE, MODULE_COLOR } from '@/lib/scene';
import { nextId, useDesigner, type View } from '@/lib/store';
import type { Module, Simulation } from '@/lib/types';
import { Header } from '../shell';
import { Button, ErrorNotice, Loading } from '../ui';
import { nudgeSelection, removeSelection, rotateSelection, useCheck, useConfig, useModuleSize, useRoofActions } from './data';
import { ListView } from './list-view';
import { SunBar } from './sun-bar';
import { StepBuilding } from './step-building';
import { StepDemand } from './step-demand';
import { StepModules } from './step-modules';
import { StepObstacles } from './step-obstacles';
import { TopView } from './top-view';

const Scene = dynamic(() => import('./scene'), { ssr: false, loading: () => <Loading className="absolute inset-0" /> });

export function Designer() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { design, step, view, tool, sun, past, future, savedAs, set, undo, redo } = useDesigner();
  const config = useConfig();
  const { check, error, stale, retry } = useCheck(design);
  const size = useModuleSize(config.data, design.module_type);
  const actions = useRoofActions(size);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);

  // The canvas exists only in the browser; the draft in this tab survives a reload or a sign-in.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.resolve(useDesigner.persist.hasHydrated() || useDesigner.persist.rehydrate()).then(() => setReady(true));
  }, []);

  const steps = [t('Gebäude', 'Building'), t('Hindernisse', 'Obstacles'), t('Module', 'Modules'), t('Verbrauch', 'Usage')];
  const violations = useMemo(() => (check && !stale ? check.violations : []), [check, stale]);
  const bad = useMemo(() => new Set(violations.map((v) => v.id)), [violations]);
  const color = useCallback((m: Module) => (bad.has(m.id) ? '#d32f2f' : (MODULE_COLOR[design.module_type] ?? DEFAULT_MODULE)), [bad, design.module_type]);
  const clearance = config.data?.states.find((s) => s.code === design.location.state)?.obstacle_m ?? 0.2;
  const watt = config.data?.catalog.find((c) => c.code === design.module_type)?.watt_peak ?? 450;
  const kwp = (design.modules.length * watt) / 1000;
  const edit = useMemo(() => ({ clearance, onFace: actions.clickFace }), [clearance, actions.clickFace]);
  const tooBig = kwp > (config.data?.max_kwp ?? 100) + 1e-6;

  const go = (n: number) => set({ step: n, tool: 'select', selection: null, draft: null, ...(view === 'list' ? {} : n === 0 && view === 'top' ? {} : { view }) });
  const calculate = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const sim = await api<Simulation>('/simulations', { body: design });
      router.push(`/ergebnis/${sim.id}`);
    } catch (e) {
      setFailed(e);
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !(el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'radio')) {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (e.key === 'Escape') return set({ tool: 'select', draft: null, selection: null });
  };
  const onViewKey = (e: KeyboardEvent) => {
    if (view === 'list' || e.metaKey || e.ctrlKey) return;
    const d = e.shiftKey ? 0.01 : 0.1;
    const arrow = ({ ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] } as Record<string, [number, number]>)[e.key];
    if (arrow) {
      e.preventDefault();
      nudgeSelection(...arrow);
    } else if (e.key === 'Delete' || e.key === 'Backspace') removeSelection();
    else if (e.key.toLowerCase() === 'r') rotateSelection();
    else if (e.key.toLowerCase() === 'd') {
      const s = useDesigner.getState();
      if (s.selection?.type !== 'module') return;
      const ids: string[] = [];
      s.change((x) => {
        const modules = [...x.modules];
        for (const m of x.modules.filter((k) => s.selection?.type === 'module' && s.selection.ids.includes(k.id))) {
          const id = nextId('M', modules);
          ids.push(id);
          modules.push({ ...m, id, area: null, x: m.x + (m.portrait ? size.width : size.height) + 0.02 });
        }
        return { ...x, modules };
      });
      s.set({ selection: { type: 'module', ids } });
    }
  };

  const views: [View, string, typeof Cube][] = [
    ['3d', '3D', Cube],
    ['top', t('Von oben', 'From above'), MapIcon],
    ['list', t('Liste', 'List'), List],
  ];
  const label = t(
    `3D-Ansicht: Gebäude mit ${design.modules.length} Solarmodulen. Die Ansicht „Liste“ enthält dieselben Angaben als Text.`,
    `3D view: building with ${design.modules.length} solar modules. The “List” view has the same information as text.`,
  );

  return (
    <div className="flex h-dvh flex-col max-lg:h-auto max-lg:min-h-dvh" onKeyDown={onKey}>
      <Header wide />
      <main id="inhalt" className="flex min-h-0 grow flex-col lg:flex-row">
        <h1 className="sr-only">{t('Dach planen', 'Plan your roof')}</h1>
        <div className="relative h-[52dvh] shrink-0 overflow-hidden max-lg:sticky max-lg:top-16 max-lg:z-20 lg:order-2 lg:h-auto lg:shrink lg:grow" onKeyDown={onViewKey} tabIndex={0} role="group" aria-label={t('Zeichenfläche. Pfeiltasten verschieben die Auswahl.', 'Drawing area. Arrow keys move the selection.')}>
          {!ready || !check ? (
            error ? (
              <div className="grid h-full place-items-center p-6">
                <ErrorNotice error={error} retry={retry} />
              </div>
            ) : (
              <Loading className="h-full" label={t('Gebäude wird aufgebaut …', 'Building the model …')} />
            )
          ) : view === '3d' ? (
            <Scene design={design} building={check.building} size={size} sun={sun} color={color} edit={edit} label={label} />
          ) : view === 'top' ? (
            <TopView design={design} building={check.building} size={size} clearance={clearance} color={color} editOutline={step === 0 && tool === 'select'} onFace={actions.clickFace} />
          ) : (
            <ListView design={design} building={check.building} size={size} violations={violations} clearance={clearance} />
          )}

          <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
            <div role="group" aria-label={t('Ansicht', 'View')} className="pointer-events-auto flex overflow-hidden rounded-lg border border-line bg-white shadow-sm">
              {views.map(([v, name, Icon]) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => set({ view: v })} className="flex min-h-10 cursor-pointer items-center gap-1.5 px-3 text-sm font-semibold hover:bg-petrol-50 aria-pressed:bg-petrol-600 aria-pressed:text-white">
                  <Icon className="size-4" aria-hidden /> {name}
                </button>
              ))}
            </div>
            <div className="pointer-events-auto flex overflow-hidden rounded-lg border border-line bg-white shadow-sm">
              <button type="button" disabled={!past.length} onClick={undo} className="grid size-10 cursor-pointer place-items-center hover:bg-petrol-50 disabled:cursor-default disabled:opacity-35" aria-label={t('Rückgängig', 'Undo')} title={t('Rückgängig (Strg + Z)', 'Undo (Ctrl + Z)')}>
                <Undo2 className="size-5" aria-hidden />
              </button>
              <button type="button" disabled={!future.length} onClick={redo} className="grid size-10 cursor-pointer place-items-center border-l border-line hover:bg-petrol-50 disabled:cursor-default disabled:opacity-35" aria-label={t('Wiederholen', 'Redo')} title={t('Wiederholen (Umschalt + Strg + Z)', 'Redo (Shift + Ctrl + Z)')}>
                <Redo2 className="size-5" aria-hidden />
              </button>
            </div>
          </div>

          {check && error && (
            <div className="absolute inset-x-3 top-16 mx-auto max-w-md">
              <ErrorNotice error={error} retry={retry} />
            </div>
          )}

          {view === '3d' && <SunBar lat={design.location.lat} lon={design.location.lon} />}
        </div>

        <section aria-label={t('Planungsschritte', 'Planning steps')} className="flex min-h-0 flex-col border-line bg-white lg:w-[25rem] lg:shrink-0 lg:border-r">
          <ol className="grid grid-cols-4 border-b border-line">
            {steps.map((name, i) => (
              <li key={name}>
                <button type="button" aria-current={step === i ? 'step' : undefined} onClick={() => go(i)} className="group flex w-full cursor-pointer flex-col items-center gap-1 border-b-3 border-transparent px-1 py-2.5 text-xs font-semibold text-muted hover:text-ink aria-[current=step]:border-petrol-600 aria-[current=step]:text-petrol-700">
                  <span className="grid size-6 place-items-center rounded-full bg-[#e6ecee] text-ink group-aria-[current=step]:bg-petrol-600 group-aria-[current=step]:text-white">{i + 1}</span>
                  {name}
                </button>
              </li>
            ))}
          </ol>
          <div className="min-h-0 grow p-5 lg:overflow-y-auto">
            {savedAs && <p className="mb-4 rounded-lg bg-petrol-50 px-3 py-2 text-sm">{t(`Sie bearbeiten „${savedAs.name}“.`, `You are editing “${savedAs.name}”.`)}</p>}
            {config.error ? (
              <ErrorNotice error={config.error} retry={() => void config.refetch()} />
            ) : !config.data ? (
              <Loading />
            ) : step === 0 ? (
              <StepBuilding config={config.data} />
            ) : step === 3 ? (
              <StepDemand config={config.data} />
            ) : !check ? (
              <Loading />
            ) : step === 1 ? (
              <StepObstacles building={check.building} />
            ) : (
              <StepModules config={config.data} building={check.building} actions={actions} />
            )}
          </div>
          <div className="grid gap-3 border-t border-line bg-white p-4 max-lg:sticky max-lg:bottom-0 max-lg:z-20">
            {violations.length > 0 && (
              <p role="alert" className="text-sm font-semibold text-danger">
                {violations.length === 1 ? t('1 Modul verletzt die Abstandsregeln (rot markiert).', '1 module breaks the spacing rules (marked red).') : t(`${violations.length} Module verletzen die Abstandsregeln (rot markiert).`, `${violations.length} modules break the spacing rules (marked red).`)}
              </p>
            )}
            {tooBig && <p role="alert" className="text-sm font-semibold text-danger">{t('Der Rechner ist auf 100 kWp begrenzt.', 'The calculator is limited to 100 kWp.')}</p>}
            {!!failed && <ErrorNotice error={failed} />}
            <dl className="tabular flex items-baseline justify-between gap-3 text-sm">
              <div>
                <dt className="text-muted">{t('Module', 'Modules')}</dt>
                <dd className="text-lg font-bold" data-testid="module-count">{design.modules.length}</dd>
              </div>
              <div>
                <dt className="text-muted">{t('Leistung', 'Power')}</dt>
                <dd className="text-lg font-bold" data-testid="kwp">{num(kwp, locale, 2)} kWp</dd>
              </div>
              <div className="text-right">
                <dt className="text-muted">{t('Preis ca.', 'Price approx.')}</dt>
                <dd className={clsx('text-lg font-bold', stale && 'opacity-50')}>{check?.cost && design.modules.length ? eur(design.segment === 'home' ? check.cost.total : check.cost.net, locale) : '–'}</dd>
              </div>
            </dl>
            <div className="flex gap-2">
              {step > 0 && (
                <Button variant="secondary" onClick={() => go(step - 1)} aria-label={t('Zurück', 'Back')}>
                  <ArrowLeft className="size-5" aria-hidden />
                </Button>
              )}
              {step < 3 ? (
                <Button className="grow" onClick={() => go(step + 1)}>
                  {t('Weiter zu', 'Next:')} {steps[step + 1]} <ArrowRight className="size-5" aria-hidden />
                </Button>
              ) : (
                <Button className="grow" busy={busy} disabled={!design.modules.length || violations.length > 0 || tooBig} onClick={calculate}>
                  <Calculator className="size-5" aria-hidden /> {design.modules.length ? t('Ertrag und Ersparnis berechnen', 'Calculate yield and savings') : t('Erst Module platzieren', 'Place modules first')}
                </Button>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
