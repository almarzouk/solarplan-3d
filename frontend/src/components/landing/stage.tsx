'use client';

// First screen and the four steps below it share one 3D scene: the page scrolls, the house stays and changes.
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { yieldColor, yieldGradient, yieldRange } from '@/lib/colors';
import { num, pct } from '@/lib/format';
import { pose, rectangleSize, sunPosition, toXyz } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { dateOf, MODULE_COLOR } from '@/lib/scene';
import type { Design, ManualBuilding, Module, Vec3 } from '@/lib/types';
import type { Inset, Shot } from '../scene/rig';
import { clock, SunCurve } from '../sun-curve';
import { LinkButton } from '../ui';
import { building, clearest, darkest, design, figures, moduleSize, sunnyDay } from './example';
import { useGlide } from './use-glide';

const Scene = dynamic(() => import('../designer/scene'), { ssr: false });
const Tag = dynamic(() => import('../scene/labels').then((m) => m.Tag), { ssr: false });
const Measure = dynamic(() => import('../scene/labels').then((m) => m.Measure), { ssr: false });

const [FROM, TO] = [5, 22];
const curve = sunnyDay.kw.slice(FROM * 4, TO * 4 + 1);
const shape = design.building as ManualBuilding;
const faces = new Map(building.faces.map((f) => [f.id, f]));
const [low, high] = yieldRange(figures.modules);
const legend = (m: Module) => yieldColor(figures.modules[m.id], low, high);
const plain = () => MODULE_COLOR['SP-440B'];
const [length, width] = rectangleSize(shape.footprint)!;
/** Length, width and eave height of the house in the first step. */
const MEASURES: { value: number; from: Vec3; to: Vec3; side: Vec3 }[] = [
  { value: length, from: [-length / 2, -width / 2 - 1.3, 0.06], to: [length / 2, -width / 2 - 1.3, 0.06], side: [0, 1, 0] },
  { value: width, from: [-length / 2 - 1.3, -width / 2, 0.06], to: [-length / 2 - 1.3, width / 2, 0.06], side: [1, 0, 0] },
  { value: shape.eave_height, from: [length / 2 + 0.9, -width / 2, 0], to: [length / 2 + 0.9, -width / 2, shape.eave_height], side: [1, 0, 0] },
];

/** Camera and time of day for the first screen and the four steps. */
const SHOTS: Shot[] = [
  { bearing: 213, angle: 4, distance: 1, focus: 0.5 },
  { bearing: 224, angle: 13, distance: 1.12, focus: 0.5 },
  { bearing: 200, angle: 14, distance: 1.2, focus: 0.6 },
  { bearing: 202, angle: 30, distance: 0.88, focus: 0.72 },
  { bearing: 186, angle: 38, distance: 0.84, focus: 0.76 },
];
/** Borders of the screen that text or labels cover. Step 2 leaves room for the tree on the right. */
const WIDE: Inset[] = [{ left: 520, top: 0.28, bottom: 0.21 }, { left: 560, top: 64 }, { left: 540, right: 250, top: 100 }, { left: 560, top: 64, bottom: 130 }, { left: 560, top: 64, bottom: 170 }];
const TALL: Inset[] = [{ top: 300, bottom: 150 }, { top: 70, bottom: 330, left: 8, right: 40 }, { top: 90, bottom: 330, right: 95 }, { top: 70, bottom: 330 }, { top: 110, bottom: 330, left: 14, right: 14 }];
const SUNS = [null, { day: 134, hour: 15.5 }, { day: 330, hour: 10 }, { day: 134, hour: 14 }, { day: 134, hour: 13.5 }];

const useMedia = (query: string, server: boolean) =>
  useSyncExternalStore(
    useCallback(
      (on) => {
        const q = matchMedia(query);
        q.addEventListener('change', on);
        return () => q.removeEventListener('change', on);
      },
      [query],
    ),
    () => matchMedia(query).matches,
    () => server,
  );

/** On a phone the text stands above and below the house, and its height depends on screen, language and font size: measured, not guessed. */
function useTall(words: RefObject<HTMLElement | null>, foot: RefObject<HTMLElement | null>, steps: RefObject<HTMLElement | null>): Inset[] {
  const [tall, setTall] = useState(TALL);
  useEffect(() => {
    const [above, below, cards] = [words.current, foot.current, [...(steps.current?.children ?? [])].map((x) => x.firstElementChild as HTMLElement)];
    if (!above || !below) return;
    const sizes = new ResizeObserver(() =>
      setTall(TALL.map((x, i) => (i ? { ...x, bottom: cards[i - 1].offsetHeight + 30 } : { top: above.offsetTop + above.offsetHeight + 8, bottom: below.offsetHeight - 20 }))),
    );
    [above, below, ...cards].forEach((el) => sizes.observe(el));
    return () => sizes.disconnect();
  }, [words, foot, steps]);
  return tall;
}

export type Over = 'bright' | 'dark' | 'solid';

export function Stage({ onOver }: { onOver: (over: Over) => void }) {
  const { t, locale } = useI18n();
  const [hour, setHour] = useState(8);
  const [dragged, setDragged] = useState(false);
  const [stage, setStage] = useState(0);
  const [top, setTop] = useState(true);
  const [ready, setReady] = useState(false);
  const desktop = useMedia('(min-width: 64rem)', true);
  const lying = useMedia('(orientation: landscape)', true); // a phone turned on its side: text left, house right
  const steps = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const tall = useTall(words, foot, steps);

  // The day starts once the house is there: morning light first, then the sun climbs to noon.
  const start = useCallback(() => {
    setReady(true);
    setHour((h) => (h === 8 ? 13.5 : h));
  }, []);

  useEffect(() => {
    const show = (el: Element) => {
      setStage(Number((el as HTMLElement).dataset.stage));
      setDragged(false);
    };
    const seen = new IntersectionObserver((e) => e.forEach((x) => x.isIntersecting && show(x.target)), { rootMargin: '-48% 0px -48% 0px' });
    const first = new IntersectionObserver(([x]) => setTop(x.intersectionRatio > 0.6), { threshold: [0.6] });
    if (hero.current && steps.current) {
      [hero.current, ...steps.current.children].forEach((el) => seen.observe(el));
      first.observe(hero.current);
    }
    return () => {
      seen.disconnect();
      first.disconnect();
    };
  }, []);

  const goal = SUNS[stage] ?? { day: sunnyDay.day_of_year, hour };
  const sunDay = useGlide(goal.day, 900);
  const sunHour = useGlide(goal.hour, dragged ? 0 : ready && hour === 13.5 && stage === 0 ? 2400 : 900);
  const sun = useMemo(() => ({ day: sunDay, hour: sunHour }), [sunDay, sunHour]);
  const count = Math.round(useGlide(stage === 1 || stage === 2 ? 0 : design.modules.length, stage === 3 ? 1300 : 500));
  const shown = useMemo<Design>(() => ({ ...design, modules: design.modules.slice(0, count) }), [count]);

  const { elevation } = sunPosition(dateOf(sunnyDay.day_of_year, sunHour), design.location.lat, design.location.lon);
  const dark = stage === 0 && elevation < 3;
  const over: Over = top ? (dark ? 'dark' : 'bright') : 'solid';
  useEffect(() => onOver(over), [over, onOver]);
  const kw = sunnyDay.kw[Math.min(95, Math.floor(sunHour * 4))];
  const power = `${num(kw, locale, 1)} kW`;
  const m = (v: number) => `${num(v, locale, v % 1 ? 1 : 0)} m`;
  const at = (x: Module) => pose(faces.get(x.face)!, x, moduleSize).centre;
  const tree = design.trees[0];
  const kwh = (x: Module) => `${num(figures.modules[x.id], locale)} kWh`;
  const picture = t('3D-Modell eines Hauses bei Bonn mit 28 Solarmodulen auf dem Süddach, umgeben von Garten, Bäumen und Rapsfeldern', '3D model of a house near Bonn with 28 solar modules on its south roof, surrounded by a garden, trees and rapeseed fields');

  return (
    <section className="relative">
      <div className="sticky top-0 h-svh overflow-hidden bg-linear-to-b from-[#7fb1e4] via-[#d9e9f3] via-55% to-[#6f8a45]">
        <div className={clsx('absolute inset-0 transition-opacity duration-700', ready ? 'opacity-100' : 'opacity-0')}>
          <Scene
            design={shown}
            building={building}
            size={moduleSize}
            sun={sun}
            color={stage === 4 ? legend : plain}
            legend={stage === 4}
            bare={stage === 1}
            zoom={false}
            shot={SHOTS[stage]}
            inset={desktop ? WIDE[stage] : lying ? { ...WIDE[stage], left: 0.5, right: 0 } : tall[stage]}
            glide
            onReady={start}
            label={picture}
            instead={
              <picture>
                <source media="(orientation: portrait)" srcSet="/bilder/mittag-hoch.webp" width={860} height={1864} />
                <img src="/bilder/mittag-breit.webp" width={1600} height={1000} alt={picture} onLoad={start} className="absolute inset-0 size-full object-cover object-right" />
              </picture>
            }
          >
            {MEASURES.map(({ value, ...line }) => (
              <Measure key={value} {...line} shown={stage === 1}>{m(value)}</Measure>
            ))}
            {stage === 1 && <Tag at={[-length / 2, -width / 4, building.height - 0.6]}>{shape.pitch}°</Tag>}
            {stage === 2 && (
              <>
                <Tag at={[tree.x, tree.y, tree.height - 0.4]}>{desktop ? t(`Baum, ${m(tree.height)} hoch`, `Tree, ${m(tree.height)} tall`) : m(tree.height)}</Tag>
                {(desktop ? design.roof_obstacles : []).map((o) => (
                  <Tag key={o.id} at={toXyz(faces.get(o.face)!, o.x, o.y, o.height)}>{o.kind === 'window' ? t('Dachfenster', 'Roof window') : t('Schornstein', 'Chimney')}</Tag>
                ))}
              </>
            )}
            {stage === 4 && (
              <>
                <Tag at={at(darkest)}>{kwh(darkest)}</Tag>
                <Tag at={at(clearest)}>{kwh(clearest)}</Tag>
              </>
            )}
          </Scene>
        </div>
      </div>

      <div className="pointer-events-none relative -mt-[100svh]">
        <div ref={hero} data-stage={0} className="relative flex h-svh min-h-[23.5rem] flex-col [container:first/size]">
          <div aria-hidden className={clsx('absolute inset-y-0 left-0 -z-0 w-full transition-opacity duration-500 max-lg:h-3/5 lg:w-3/5', dark ? 'bg-linear-to-r from-ink/70 to-transparent max-lg:bg-linear-to-b' : 'bg-linear-to-r from-white/60 via-white/35 to-transparent max-lg:bg-linear-to-b')} />
          <div className={clsx('relative mx-auto w-full max-w-[88rem] grow px-4 pt-20 transition-colors duration-500 sm:px-8 lg:pt-[14svh]', dark && 'on-dark text-white')}>
            <h1 className="max-w-[11ch] text-[clamp(2.7rem,6.4vw,6.25rem)] leading-[0.96] font-extrabold tracking-[-0.035em]">{t('Ihr Solardach, geplant in 3D.', 'Your solar roof, planned in 3D.')}</h1>
            <p className="mt-4 max-w-[27rem] text-[1.05rem] leading-relaxed font-medium lg:mt-6 lg:text-xl tiny:hidden">
              {t('Haus nachbauen, Dach belegen und für jede Viertelstunde sehen, was die Sonne bringt.', 'Model your house, cover the roof and see what the sun delivers in every quarter-hour.')}{' '}
              <span className="short:hidden">{t('Gerechnet mit zehn Jahren echter Wetterdaten.', 'Calculated with ten years of real weather data.')}</span>
            </p>
            <div ref={words} className="pointer-events-auto mt-5 flex w-fit flex-wrap items-center gap-x-6 gap-y-3 lg:mt-8">
              <LinkButton href="/planer" className="min-h-13 px-7 text-lg">
                {t('Dach planen', 'Plan your roof')} <ArrowRight className="size-5" aria-hidden />
              </LinkButton>
              <a href="#ablauf" className="link rounded font-semibold max-sm:hidden">{t('So funktioniert es', 'How it works')}</a>
            </div>
          </div>
          <div ref={foot} className="pointer-events-auto relative bg-linear-to-t from-ink/80 to-transparent px-4 pt-8 pb-4 text-white sm:px-8">
            <div className="mx-auto max-w-[88rem]">
              <SunCurve
                dark
                className="h-28 lg:h-36 short:h-24"
                values={curve}
                from={FROM}
                to={TO}
                hour={sunHour}
                onChange={(h) => {
                  setDragged(true);
                  setHour(h);
                }}
                marks={[6, 9, 12, 15, 18, 21]}
                label={t('Uhrzeit am 14. Mai', 'Time on 14 May')}
                text={t(`${clock(sunHour)} Uhr, ${power}, ${elevation > 0 ? `Sonne ${Math.round(elevation)} Grad hoch` : 'Sonne unter dem Horizont'}`, `${clock(sunHour)}, ${power}, ${elevation > 0 ? `sun ${Math.round(elevation)} degrees high` : 'sun below the horizon'}`)}
                bubble={`${clock(Math.round(sunHour * 4) / 4)} · ${power}`}
              />
              <p className="mt-2 px-4 text-sm text-white/90">
                <span className="short:hidden">{t('Ein echter Tag auf diesem Dach:', 'A real day on this roof:')} </span>
                {t('14. Mai 2022 in Bonn. Ziehen Sie die Sonne.', '14 May 2022 in Bonn. Drag the sun.')}
              </p>
            </div>
          </div>
        </div>

        <div id="ablauf" ref={steps} className="scroll-mt-0">
          <Step stage={1} title={t('Haus nachbauen', 'Model your house')}>
            <p>{t('Grundriss, Dachform, Höhe und Neigung eingeben, und das Haus steht. In NRW, Niedersachsen und Baden-Württemberg genügt die Adresse: Dach, Nachbarhäuser und Luftbild kommen dann aus amtlichen Daten.', 'Enter outline, roof shape and height, and the house is there. In North Rhine-Westphalia, Lower Saxony and Baden-Württemberg an address is enough: roof, neighbours and aerial image come from official data.')}</p>
          </Step>
          <Step stage={2} title={t('Schatten mitrechnen', 'Count the shade')}>
            <p>{t('Bäume, Nachbarhäuser, Dachfenster und Schornstein stehen dort, wo sie wirklich stehen. So fällt der Schatten Ende November um 10 Uhr, wenn die Sonne tief steht.', 'Trees, neighbouring houses, roof windows and the chimney stand where they really are. This is how the shadow falls at 10 am in late November, when the sun is low.')}</p>
          </Step>
          <Step stage={3} title={t('Dach belegen', 'Cover the roof')}>
            <p>{t('Ein Klick füllt die Fläche, danach lässt sich jedes Modul einzeln verschieben. Abstände zum Rand, zum Fenster und zur Brandwand prüft der Planer sofort.', 'One click fills the area, then you can move every single module. The planner checks distances to the edge, the window and the party wall at once.')}</p>
            <p className="text-2xl font-bold tracking-tight">{t(`${figures.module_count} Module, ${num(figures.kwp, locale, 2)} kWp`, `${figures.module_count} modules, ${num(figures.kwp, locale, 2)} kWp`)}</p>
          </Step>
          <Step stage={4} title={t('Ertrag ablesen', 'Read the yield')}>
            <p>{t(`Jedes Modul zeigt, was es im Jahr liefert. Hier kostet der Baum das Modul neben ihm ${pct(figures.module_shading[darkest.id], locale)} seines Ertrags, die ganze Anlage aber nur ${pct(figures.shading_loss, locale, 1)}.`, `Every module shows what it delivers per year. Here the tree costs the module next to it ${pct(figures.module_shading[darkest.id], locale)} of its yield, but the whole system only ${pct(figures.shading_loss, locale, 1)}.`)}</p>
            <div>
              <div className="h-3 rounded-full" style={{ background: yieldGradient }} aria-hidden />
              <p className="mt-1.5 flex justify-between text-sm font-semibold">
                <span>{num(low, locale)} kWh</span>
                <span>{num(high, locale)} kWh</span>
              </p>
            </div>
          </Step>
        </div>
      </div>
    </section>
  );
}

function Step({ stage, title, children }: { stage: number; title: string; children: ReactNode }) {
  return (
    <section data-stage={stage} className="mx-auto flex min-h-[115svh] w-full max-w-[88rem] items-end px-3 pb-3 sm:px-8 lg:items-center lg:pb-0">
      <div className="pointer-events-auto grid w-full gap-4 rounded-3xl bg-white p-6 text-[1.05rem] leading-relaxed max-lg:landscape:w-1/2 lg:max-w-[27rem] lg:p-8 lg:text-lg">
        <h2 className="text-3xl font-extrabold lg:text-4xl">{title}</h2>
        {children}
      </div>
    </section>
  );
}
