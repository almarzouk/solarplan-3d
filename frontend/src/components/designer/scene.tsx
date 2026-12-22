'use client';

import { OrbitControls } from '@react-three/drei';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { fits, snap, sunPosition, toUv, toXyz, type Size } from '@/lib/geometry';
import { dateOf } from '@/lib/scene';
import { dragTag, useDesigner } from '@/lib/store';
import type { BuildingGeometry, Design, Face, Module, Vec2, Vec3 } from '@/lib/types';
import { AerialGround, BoxMesh, FaceLine, Ground, House, Modules, RoofObstacleMesh, sky, Sun, TreeMesh } from './house';
import { Credit } from './top-view';

export const sceneReach = (b: BuildingGeometry, d: Pick<Design, 'trees' | 'boxes'>) =>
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
  sun: { day: number; hour: number; on: boolean };
  color: (m: Module) => string;
  label: string;
  /** Without actions the scene can only be turned and zoomed. */
  edit?: { clearance: number; onFace: (f: Face, uv: Vec2) => void };
  zoom?: boolean;
  distance?: number;
  /** Height the camera looks at, as a share of the building height. */
  focus?: number;
}

export default function Scene({ sun, label, zoom = true, distance = 1, focus = 0.42, ...p }: Props) {
  const reach = sceneReach(p.building, p.design);
  const { lat, lon } = p.design.location;
  const pos = sun.on ? sunPosition(dateOf(sun.day, sun.hour), lat, lon) : { azimuth: 200, elevation: 48 };
  const own = Math.max(...p.building.footprint.map((q) => Math.hypot(...q)), 6);
  const far = (own * 1.750 + p.building.height * 1.1) * distance;
  // Among real neighbours the camera starts higher, above their roofs. A new building starts a new camera.
  const around = p.building.neighbours.length > 0;
  const lift = around ? Math.max(far * 1.25, p.building.height * 2.6) : far * 0.72;
  const site = p.building.aerial?.url ?? 'manual';
  return (
    <div role="img" aria-label={label} className="absolute inset-0" style={{ background: sky(pos.elevation) }}>
      <Canvas
        key={site}
        frameloop="demand"
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ position: [far * 0.62, lift, far * 0.98], fov: 38, near: 0.5, far: 900 }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.NeutralToneMapping }}
        onPointerMissed={() => p.edit && useDesigner.getState().tool === 'select' && useDesigner.getState().set({ selection: null })}
      >
        <group rotation={[-Math.PI / 2, 0, 0]}>
          <Sun azimuth={pos.azimuth} elevation={pos.elevation} reach={reach} />
          <Ground size={Math.max(90, reach * 5)} />
          {p.building.aerial && <AerialGround key={p.building.aerial.url} aerial={p.building.aerial} />}
          <Content {...p} />
          <North r={own + 3} />
        </group>
        <OrbitControls makeDefault enableZoom={zoom} enablePan={zoom} target={[0, p.building.height * (around ? 0.85 : focus), 0]} maxPolarAngle={1.5} minDistance={5} maxDistance={260} enableDamping={false} />
        <Refresh />
      </Canvas>
      {p.building.aerial && <Credit text={p.building.aerial.attribution} />}
    </div>
  );
}

/** The frame loop only runs on demand; fonts, textures and resizes need one more frame. */
function Refresh() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  });
  return null;
}

function North({ r }: { r: number }) {
  return (
    <group position={[0, r, 0.02]}>
      <mesh position={[0, 0.5, 0]}>
        <coneGeometry args={[0.45, 1.500, 3]} />
        <meshBasicMaterial color="#0a5156" />
      </mesh>
      <mesh position={[0, -0.700, 0]}>
        <boxGeometry args={[0.18, 1.1, 0.02]} />
        <meshBasicMaterial color="#0a5156" />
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

function Content({ design, building, size, color, edit }: Omit<Props, 'sun' | 'label'>) {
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
      return picked?.includes(m.id) ? '#ffbf1f' : color(m);
    },
    [edit, color, picked, faces, design.modules, design.roof_obstacles, size, clearance],
  );
  const selectedFace = selection?.type === 'face' ? selection.id : null;
  const onFace = edit && ((f: Face, e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    edit.onFace(f, toUv(f, [e.point.x, -e.point.z, e.point.y]));
  });

  return (
    <>
      <House building={building} selectedFace={selectedFace} business={design.segment === 'business'} onFace={onFace} />
      <Modules faces={faces} modules={design.modules} size={size} colors={colors} onPointerDown={edit && onModule} solid={!!edit && tool === 'select'} />
      {design.roof_obstacles.map((o) => {
        const face = faces.get(o.face);
        return face && <RoofObstacleMesh key={o.id} face={face} o={o} selected={selection?.type === 'roof_obstacle' && selection.id === o.id} onPointerDown={edit && onItem('roof_obstacle', o, face)} />;
      })}
      {design.trees.map((x) => (
        <TreeMesh key={x.id} tree={x} selected={selection?.type === 'tree' && selection.id === x.id} onPointerDown={edit && onItem('tree', x, null)} />
      ))}
      {design.boxes.map((x) => (
        <BoxMesh key={x.id} box={x} selected={selection?.type === 'box' && selection.id === x.id} onPointerDown={edit && onItem('box', x, null)} />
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
      <FaceLine face={face} points={points} color="#ffbf1f" closed={points.length > 2} />
      {points.map(([x, y], i) => (
        <mesh key={i} position={toXyz(face, x, y, 0.08)}>
          <sphereGeometry args={[0.13, 12, 8]} />
          <meshBasicMaterial color="#ffbf1f" />
        </mesh>
      ))}
    </>
  );
}
