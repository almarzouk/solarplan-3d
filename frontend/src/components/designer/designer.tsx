'use client';

import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Box as Cube, List, Map as MapIcon, Redo2, Undo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { api } from '@/lib/api';
import { eur, num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { DEFAULT_MODULE, MODULE_COLOR } from '@/lib/scene';
import { emptyDesign, nextId, useDesigner, withSegment, type View } from '@/lib/store';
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

/** From this width on the panel floats over the scene; below it the scene stays on top while the form scrolls. */
const query = '(min-width: 64rem)';
const useWide = () =>
  useSyncExternalStore(
    (on) => {
      const q = matchMedia(query);
      q.addEventListener('change', on);
      return () => q.removeEventListener('change', on);
    },
    () => matchMedia(query).matches,
    () => true,
  );
const WIDE = { left: 440, right: 24, top: 76, bottom: 150 };
const TALL = { top: 62, bottom: 16 };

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
    void Promise.resolve(useDesigner.persist.hasHydrated() || useDesigner.persist.rehydrate()).then(() => {
      // The link for businesses opens with a hall. A saved design stays as it is; a draft comes back with undo.
      if (new URLSearchParams(location.search).get('gebaeude') === 'halle') {
        const s = useDesigner.getState();
        if (s.savedAs) s.load(withSegment(emptyDesign(), 'business'));
        else s.change((d) => withSegment(d, 'business'));
        history.replaceState(null, '', location.pathname + location.hash);
      }
      setReady(true);
    });
  }, []);
  const wide = useWide();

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
    if (view === 'list' || e.metaKey || e.ctrlKey || e.target instanceof HTMLInputElement) return; // the sun has its own arrow keys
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

  const round = 'grid size-10 cursor-pointer place-items-center rounded-full hover:bg-surface-2 disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent';
  const beside = 'absolute inset-0 lg:left-[26.5rem]';

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh" onKeyDown={onKey}>
      <Header wide />
      <main id="inhalt" className="relative flex min-h-0 grow flex-col">
        <h1 className="sr-only">{t('Dach planen', 'Plan your roof')}</h1>
        <div
          className="shrink-0 focus-visible:-outline-offset-4 max-lg:sticky max-lg:top-16 max-lg:z-20 lg:absolute lg:inset-0"
          onKeyDown={onViewKey}
          tabIndex={0}
          role="group"
          aria-label={t('Zeichenfläche. Pfeiltasten verschieben die Auswahl.', 'Drawing area. Arrow keys move the selection.')}
        >
          <div className={clsx('relative h-[43svh] overflow-hidden lg:h-full', view === '3d' ? 'bg-linear-to-b from-[#a4c8ea] via-[#dfeaf0] to-[#a9ba88]' : view === 'top' ? 'bg-[#dde6d1]' : 'bg-white')}>
            {!ready || !check ? (
              error ? (
                <div className={clsx(beside, 'grid place-items-center p-6')}>
                  <ErrorNotice error={error} retry={retry} />
                </div>
              ) : (
                <Loading className={clsx(beside, 'text-ink')} label={t('Gebäude wird aufgebaut …', 'Building the model …')} />
              )
            ) : view === '3d' ? (
              <Scene design={design} building={check.building} size={size} sun={sun} color={color} edit={edit} label={label} inset={wide ? WIDE : TALL} />
            ) : view === 'top' ? (
              <div className={beside}>
                <TopView design={design} building={check.building} size={size} clearance={clearance} color={color} editOutline={step === 0 && tool === 'select'} onFace={actions.clickFace} />
              </div>
            ) : (
              <div className={beside}>
                <ListView design={design} building={check.building} size={size} violations={violations} clearance={clearance} />
              </div>
            )}

            <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2 lg:top-4 lg:right-4 lg:left-[27.5rem]">
              <div role="group" aria-label={t('Ansicht', 'View')} className="pointer-events-auto flex gap-0.5 rounded-full bg-white p-1 shadow-float">
                {views.map(([v, name, Icon]) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => set({ view: v })} className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold whitespace-nowrap sm:px-3.5 hover:bg-surface-2 aria-pressed:bg-ink aria-pressed:text-white">
                    <Icon className="size-4 max-[24rem]:hidden" aria-hidden /> {name}
                  </button>
                ))}
              </div>
              <div className="pointer-events-auto flex gap-0.5 rounded-full bg-white p-1 shadow-float">
                <button type="button" disabled={!past.length} onClick={undo} className={round} aria-label={t('Rückgängig', 'Undo')} title={t('Rückgängig (Strg + Z)', 'Undo (Ctrl + Z)')}>
                  <Undo2 className="size-5" aria-hidden />
                </button>
                <button type="button" disabled={!future.length} onClick={redo} className={round} aria-label={t('Wiederholen', 'Redo')} title={t('Wiederholen (Umschalt + Strg + Z)', 'Redo (Shift + Ctrl + Z)')}>
                  <Redo2 className="size-5" aria-hidden />
                </button>
              </div>
            </div>

            {check && error && (
              <div className="absolute inset-x-3 top-18 mx-auto max-w-md lg:left-[27.5rem]">
                <ErrorNotice error={error} retry={retry} />
              </div>
            )}
          </div>
          {view === '3d' && ready && check && <SunBar lat={design.location.lat} lon={design.location.lon} left="lg:left-[27.5rem]" />}
        </div>

        <section aria-label={t('Planungsschritte', 'Planning steps')} className="flex min-h-0 grow flex-col bg-white lg:absolute lg:inset-y-4 lg:left-4 lg:w-[24.5rem] lg:overflow-hidden lg:rounded-3xl lg:shadow-float">
          <ol className="flex gap-1.5 px-4 pt-4 sm:px-6 lg:pt-5">
            {steps.map((name, i) => (
              <li key={name} className="grow">
                <button type="button" aria-current={step === i ? 'step' : undefined} onClick={() => go(i)} className="group grid w-full cursor-pointer gap-2 rounded-lg pb-2 text-left text-[0.8rem] leading-tight font-medium whitespace-nowrap text-muted hover:text-ink aria-[current=step]:font-bold aria-[current=step]:text-ink">
                  <span aria-hidden className={clsx('h-1.5 rounded-full transition-colors', i < step ? 'bg-ink' : i === step ? 'bg-sun' : 'bg-surface-2 group-hover:bg-line')} />
                  <span>
                    {i + 1} {name}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="min-h-0 grow px-4 pt-5 pb-8 sm:px-6 lg:overflow-y-auto lg:[scrollbar-width:thin]">
            {savedAs && <p className="mb-5 rounded-2xl bg-sun-soft px-4 py-3 text-sm font-medium">{t(`Sie bearbeiten „${savedAs.name}“.`, `You are editing “${savedAs.name}”.`)}</p>}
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
              <StepModules config={config.data} building={check.building} actions={actions} size={size} />
            )}
          </div>
          <div className="grid gap-3 bg-white px-4 py-3 shadow-[0_-1px_0_var(--color-line)] max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 lg:gap-4 lg:py-5">
            {violations.length > 0 && (
              <p role="alert" className="text-sm font-semibold text-danger">
                {violations.length === 1 ? t('1 Modul verletzt die Abstandsregeln (rot markiert).', '1 module breaks the spacing rules (marked red).') : t(`${violations.length} Module verletzen die Abstandsregeln (rot markiert).`, `${violations.length} modules break the spacing rules (marked red).`)}
              </p>
            )}
            {tooBig && <p role="alert" className="text-sm font-semibold text-danger">{t('Der Rechner ist auf 100 kWp begrenzt.', 'The calculator is limited to 100 kWp.')}</p>}
            {!!failed && <ErrorNotice error={failed} />}
            <div className="flex items-center justify-between gap-3 sm:gap-4 lg:flex-col lg:items-stretch">
              <dl className="flex min-w-0 items-end gap-3 sm:gap-8 lg:justify-between lg:gap-4">
                <div>
                  <dt className="text-xs font-medium text-muted">{t('Module', 'Modules')}</dt>
                  <dd className="figure-type mt-1 text-xl lg:text-[1.6rem]" data-testid="module-count">{design.modules.length}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted">{t('Leistung', 'Power')}</dt>
                  <dd className="figure-type mt-1 text-xl whitespace-nowrap lg:text-[1.6rem]" data-testid="kwp">{num(kwp, locale, 2)} kWp</dd>
                </div>
                <div className="max-sm:hidden">
                  <dt className="text-xs font-medium text-muted">{t('Preis ca.', 'Price approx.')}</dt>
                  <dd className={clsx('figure-type mt-1 text-xl whitespace-nowrap lg:text-[1.6rem]', stale && 'opacity-50')}>{check?.cost && design.modules.length ? eur(design.segment === 'home' ? check.cost.total : check.cost.net, locale) : '–'}</dd>
                </div>
              </dl>
              <div className="flex shrink-0 gap-2">
                {step > 0 && (
                  <Button variant="secondary" icon onClick={() => go(step - 1)} aria-label={t('Zurück', 'Back')}>
                    <ArrowLeft className="size-5" aria-hidden />
                  </Button>
                )}
                {step < 3 ? (
                  <Button className="shrink lg:grow" onClick={() => go(step + 1)}>
                    <span>
                      <span className="max-lg:sr-only">{t('Weiter zu ', 'Next: ')}</span>
                      {steps[step + 1]}
                    </span>
                    <ArrowRight className="size-5 max-[26rem]:hidden" aria-hidden />
                  </Button>
                ) : (
                  <Button className="shrink lg:grow lg:px-4" busy={busy} disabled={!design.modules.length || violations.length > 0 || tooBig} onClick={calculate} aria-label={design.modules.length ? t('Ertrag und Ersparnis berechnen', 'Calculate yield and savings') : undefined}>
                    {!design.modules.length ? (
                      t('Erst Module platzieren', 'Place modules first')
                    ) : (
                      <>
                        <span className="lg:hidden">{t('Berechnen', 'Calculate')}</span>
                        <span className="max-lg:hidden">{t('Ertrag und Ersparnis berechnen', 'Calculate yield and savings')}</span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
