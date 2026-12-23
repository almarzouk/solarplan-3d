'use client';

import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { fits, ringArea, snap, sunPosition, toUv, toXyz, type Size } from '@/lib/geometry';
import { useI18n } from '@/lib/i18n';
import { dateOf } from '@/lib/scene';
import { dragTag, useDesigner } from '@/lib/store';
import type { BuildingGeometry, Design, Face, Module, Vec2, Vec3 } from '@/lib/types';
import type { Style } from '../scene/building';
import { AerialGround } from '../scene/aerial';
import { TreeMesh } from '../scene/foliage';
import { Countryside, Garden } from '../scene/garden';
import { BoxMesh, FaceLine, House, Neighbours, RoofObstacleMesh, type Finish } from '../scene/house';
import { Modules } from '../scene/modules';
import { Rig, type Inset, type Shot } from '../scene/rig';
import { Sky } from '../scene/sky';
import { Credit } from './top-view';

const sceneReach = (b: BuildingGeometry, d: Pick<Design, 'trees' | 'boxes'>) =>
  Math.min(
    160,
    Math.max(
      14,
      ...b.footprint.map((p) => Math.hypot(...p) + b.height * 0.8),
      ...d.trees.map((t) => Math.hypot(t.x, t.y) + t.height / 2),
      ...d.boxes.map((x) => Math.hypot(x.x, x.y) + Math.max(x.w, x.d) / 2),
      ...b.neighbours.flatMap((n) => n.roofs.flatMap((r) => r.map((p) => Math.hypot(p[0], p[1])))),
    ),
  );

interface Props {
  design: Design;
  building: BuildingGeometry;
  size: Size;
  sun: { day: number; hour: number };
  color: (m: Module) => string;
  label: string;
  /** Without actions the scene can only be turned and zoomed. */
  edit?: { clearance: number; onFace: (f: Face, uv: Vec2) => void };
  /** Off inside a page that scrolls: the wheel and vertical swipes then belong to the page. */
  zoom?: boolean;
  shot?: Shot;
  inset?: Inset;
  /** Glide to a new shot instead of jumping. */
  glide?: boolean;
  /** Show module colours as in the legend, with a quiet roof below them. */
  legend?: boolean;
  /** Only the building: trees and everything on the roof are hidden, but stay loaded. */
  bare?: boolean;
  onReady?: () => void;
  /** Shown where the browser has no 3D. By default a hint at the other views of the planner. */
  instead?: ReactNode;
  /** More to draw, in the engine's coordinates. */
  children?: ReactNode;
}

const QUIET: Finish = { roof: '#6d7471' };
/** Sharper shadows where a mouse and enough cores suggest a real computer; phones get the smaller map. */
const detail = () => (matchMedia('(pointer: fine)').matches && navigator.hardwareConcurrency >= 8 ? 4096 : 2048);

export default function Scene({ sun, label, zoom = true, shot, inset, glide, onReady, instead, children, ...p }: Props) {
  const { t } = useI18n();
  const [losses, setLosses] = useState(0);
  const onLost = useCallback(() => {
    supported = undefined; // the browser may refuse a second one
    setLosses((n) => n + 1);
  }, []);
  const reach = sceneReach(p.building, p.design);
  const { lat, lon } = p.design.location;
  const pos = sunPosition(dateOf(sun.day, sun.hour), lat, lon);
  const own = Math.max(...p.building.footprint.map((q) => Math.hypot(...q)), 6);
  // Among real neighbours the camera starts higher, above their roofs; above a flat roof it has to look down.
  const around = p.building.neighbours.length > 0;
  const view: Shot = { angle: around ? 46 : p.building.faces[0]?.flat ? 30 : 18, focus: around ? 0.8 : 0.42, ...shot };
  const official = p.design.building.source === 'official';
  // A new official building starts a new camera.
  const site = p.building.aerial?.url ?? 'manual';
  if (!webgl() || losses > 5)
    return instead ?? (
      <div className="absolute inset-0 grid place-items-center bg-surface p-8 text-center text-muted">
        <p className="max-w-sm">{t('Dieser Browser kann keine 3D-Ansicht zeigen. Die Ansichten „Von oben“ und „Liste“ im Planer funktionieren trotzdem.', 'This browser cannot show the 3D view. The planner’s “From above” and “List” views still work.')}</p>
      </div>
    );
  return (
    <div role="img" aria-label={label} className="absolute inset-0">
      <Canvas
        key={`${site}/${losses}`}
        frameloop="demand"
        shadows="percentage"
        dpr={[1, 1.75]}
        camera={{ fov: 30, near: 1, far: 1700 }}
        gl={{ antialias: true, preserveDrawingBuffer: !glide, toneMapping: THREE.NeutralToneMapping }}
        onPointerMissed={() => p.edit && useDesigner.getState().tool === 'select' && useDesigner.getState().set({ selection: null })}
      >
        <Sky azimuth={pos.azimuth} elevation={pos.elevation} reach={reach} detail={detail()} />
        <group rotation={[-Math.PI / 2, 0, 0]}>
          <Countryside elevation={pos.elevation} day={sun.day} open={!official} />
          {p.building.aerial && <AerialGround key={p.building.aerial.url} aerial={p.building.aerial} />}
          <Content {...p} elevation={pos.elevation} />
          {p.edit && <North r={own + 3.5} />}
          {children}
        </group>
        <OrbitControls makeDefault enableZoom={zoom} enablePan={zoom} maxPolarAngle={1.5} minDistance={5} maxDistance={260} enableDamping={false} />
        <Rig radius={own} height={p.building.height} shot={view} inset={inset} glide={glide} />
        <Refresh page={!zoom} onReady={onReady} onLost={onLost} />
      </Canvas>
      {p.building.aerial && <Credit text={p.building.aerial.attribution} />}
    </div>
  );
}

let supported: boolean | undefined;
const webgl = () => (supported ??= !!document.createElement('canvas').getContext('webgl2'));

/** Swiping up and down over an embedded scene scrolls the page; the controls would block that. */
function letScroll(canvas: HTMLElement) {
  canvas.style.touchAction = 'pan-y';
}

/** The frame loop only runs on demand; fonts, textures and resizes need one more frame. */
function Refresh({ page, onReady, onLost }: { page: boolean; onReady?: () => void; onLost: () => void }) {
  const { invalidate, controls, gl, scene, camera } = useThree();
  const frames = useRef(0);
  useEffect(() => {
    invalidate();
  });
  useEffect(() => {
    if (controls && page) letScroll(gl.domElement);
  }, [controls, page, gl]);
  // Phones take the graphics memory away from pages in the background. Draw again when the visitor is back, on a new canvas if the old one is dead.
  useEffect(() => {
    const canvas = gl.domElement;
    let lost = false;
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      if (lost) onLost();
      else invalidate();
    };
    const lose = () => {
      lost = true;
      back();
    };
    canvas.addEventListener('webglcontextlost', lose);
    document.addEventListener('visibilitychange', back);
    return () => {
      canvas.removeEventListener('webglcontextlost', lose);
      document.removeEventListener('visibilitychange', back);
    };
  }, [gl, invalidate, onLost]);
  useFrame(() => {
    if (++frames.current === 2) {
      gl.compile(scene, camera); // also what is still hidden, so that nothing has to wait when it appears
      onReady?.();
    } else if (frames.current < 2) invalidate();
  });
  return null;
}

function North({ r }: { r: number }) {
  return (
    <group position={[0, r, 0.02]}>
      <mesh position={[0, 0.5, 0]}>
        <coneGeometry args={[0.45, 1.5, 3]} />
        <meshBasicMaterial color="#13201a" />
      </mesh>
      <mesh position={[0, -0.7, 0]}>
        <boxGeometry args={[0.18, 1.1, 0.02]} />
        <meshBasicMaterial color="#13201a" />
      </mesh>
    </group>
  );
}

type Drag =
  | { type: 'modules'; ids: string[]; face: Face; from: Vec2; before: Module[]; tag: string }
  | { type: 'roof_obstacle'; ids: string[]; face: Face; from: Vec2; before: { id: string; x: number; y: number }[]; tag: string }
  | { type: 'tree' | 'box'; ids: string[]; face: null; from: Vec2; before: { id: string; x: number; y: number }[]; tag: string };

/** The camera must hold still while something is dragged. */
function turnable(controls: unknown, on: boolean) {
  if (controls) (controls as { enabled: boolean }).enabled = on;
}

function Content({ design, building, size, color, edit, legend, bare, elevation }: Pick<Props, 'design' | 'building' | 'size' | 'color' | 'edit' | 'legend' | 'bare'> & { elevation: number }) {
  const faces = useMemo(() => new Map(building.faces.map((f) => [f.id, f])), [building.faces]);
  const selection = useDesigner((s) => (edit ? s.selection : null));
  const draft = useDesigner((s) => (edit ? s.draft : null));
  const tool = useDesigner((s) => (edit ? s.tool : 'select'));
  const { camera, gl, controls } = useThree();
  const drag = useRef<Drag | null>(null);
  const clearance = edit?.clearance ?? 0;

  /** Where the pointer meets the plane of a face, or the ground. */
  const hit = useCallback(
    (e: PointerEvent, face: Face | null): Vec2 | null => {
      const r = gl.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const world = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y);
      const plane = face ? new THREE.Plane().setFromNormalAndCoplanarPoint(world(face.n), world(face.origin)) : new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      if (!p) return null;
      const local: Vec3 = [p.x, -p.z, p.y];
      return face ? toUv(face, local) : [local[0], local[1]];
    },
    [camera, gl],
  );

  useEffect(() => {
    if (!edit) return;
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const at = hit(e, d.face);
      if (!at) return;
      const [dx, dy] = [at[0] - d.from[0], at[1] - d.from[1]];
      if (Math.hypot(dx, dy) < 0.04) return;
      const { change } = useDesigner.getState();
      const moved = <I extends { id: string; x: number; y: number }>(items: I[]) =>
        items.map((i) => {
          const o = d.before.find((b) => b.id === i.id);
          return o ? { ...i, x: o.x + dx, y: o.y + dy } : i;
        });
      change((s) => {
        if (d.type === 'roof_obstacle') return { ...s, roof_obstacles: moved(s.roof_obstacles) };
        if (d.type === 'tree') return { ...s, trees: moved(s.trees) };
        if (d.type === 'box') return { ...s, boxes: moved(s.boxes) };
        const modules = moved(s.modules);
        return { ...s, modules: d.ids.length === 1 ? modules.map((m) => (m.id === d.ids[0] ? snap(m, modules, size) : m)) : modules };
      }, d.tag);
    };
    const end = () => {
      if (!drag.current) return;
      drag.current = null;
      turnable(controls, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [edit, hit, size, controls]);

  const begin = (d: Drag, e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    drag.current = d;
    turnable(controls, false);
  };
  const onModule = (m: Module, e: ThreeEvent<PointerEvent>) => {
    if (tool !== 'select' || e.button !== 0) return;
    const s = useDesigner.getState();
    const current = s.selection?.type === 'module' ? s.selection.ids : [];
    const ids = e.shiftKey ? (current.includes(m.id) ? current.filter((i) => i !== m.id) : [...current, m.id]) : current.includes(m.id) ? current : [m.id];
    s.set({ selection: ids.length ? { type: 'module', ids } : null });
    const face = faces.get(m.face)!;
    const from = hit(e.nativeEvent, face);
    const mine = design.modules.filter((x) => ids.includes(x.id) && x.face === m.face);
    if (from) begin({ type: 'modules', ids: mine.map((x) => x.id), face, from, before: mine, tag: dragTag() }, e);
  };
  const onItem = (type: 'roof_obstacle' | 'tree' | 'box', item: { id: string; x: number; y: number }, face: Face | null) => (e: ThreeEvent<PointerEvent>) => {
    if (tool !== 'select' || e.button !== 0) return;
    useDesigner.getState().set({ selection: { type, id: item.id } });
    const from = hit(e.nativeEvent, face);
    if (from) begin({ type, ids: [item.id], face, from, before: [item], tag: dragTag() } as Drag, e);
  };

  const picked = selection?.type === 'module' ? selection.ids : null;
  const colors = useCallback(
    (m: Module) => {
      if (!edit) return color(m);
      const ok = !picked?.includes(m.id) || fits(faces.get(m.face)!, m, design.modules, design.roof_obstacles, size, clearance);
      if (!ok) return '#d32f2f';
      return picked?.includes(m.id) ? '#ffc400' : color(m);
    },
    [edit, color, picked, faces, design.modules, design.roof_obstacles, size, clearance],
  );
  const selectedFace = selection?.type === 'face' ? selection.id : null;
  const onFace = edit && ((f: Face, e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    edit.onFace(f, toUv(f, [e.point.x, -e.point.z, e.point.y]));
  });

  const official = design.building.source === 'official';
  // The survey does not say what a building is for. A business with a wide and low one most likely has a hall.
  const hall = design.segment === 'business' && building.height < 15 && ringArea(building.footprint) > 400;
  const style: Style = official && !hall ? 'official' : design.segment;
  const party = design.building.source === 'manual' ? design.building.party_edges : undefined;

  return (
    <>
      <House building={building} party={party} style={style} elevation={elevation} finish={legend ? QUIET : undefined} selectedFace={selectedFace} onFace={onFace} />
      {official ? <Neighbours building={building} /> : <Garden building={building} party={party} boxes={design.boxes} style={style} />}
      <Modules faces={faces} modules={design.modules} size={size} colors={colors} onPointerDown={edit && onModule} solid={!!edit && tool === 'select'} legend={legend} />
      <group visible={!bare}>
        {design.roof_obstacles.map((o) => {
          const face = faces.get(o.face);
          return face && <RoofObstacleMesh key={o.id} face={face} o={o} selected={selection?.type === 'roof_obstacle' && selection.id === o.id} onPointerDown={edit && onItem('roof_obstacle', o, face)} />;
        })}
        {design.trees.map((x) => (
          <TreeMesh key={x.id} tree={x} selected={selection?.type === 'tree' && selection.id === x.id} onPointerDown={edit && onItem('tree', x, null)} />
        ))}
      </group>
      {design.boxes.map((x) => (
        <BoxMesh key={x.id} box={x} elevation={elevation} selected={selection?.type === 'box' && selection.id === x.id} onPointerDown={edit && onItem('box', x, null)} />
      ))}
      {edit &&
        building.faces
          .filter((f) => f.id === selectedFace || tool !== 'select')
          .flatMap((f) => (f.usable ?? []).map((ring, i) => <FaceLine key={`${f.id}${i}`} face={f} points={ring} color="#ffffff" />))}
      {draft && faces.get(draft.face) && draft.points.length > 0 && <Draft face={faces.get(draft.face)!} points={draft.points} />}
    </>
  );
}

function Draft({ face, points }: { face: Face; points: Vec2[] }) {
  return (
    <>
      <FaceLine face={face} points={points} color="#ffd11a" width={0.09} closed={points.length > 2} />
      {points.map(([x, y], i) => (
        <mesh key={i} position={toXyz(face, x, y, 0.08)}>
          <sphereGeometry args={[0.13, 12, 8]} />
          <meshBasicMaterial color="#ffd11a" />
        </mesh>
      ))}
    </>
  );
}
