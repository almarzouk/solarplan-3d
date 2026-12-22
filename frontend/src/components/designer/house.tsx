'use client';

// Everything visible in the 3D scene. Coordinates are the engine's: x east, y north, z up, in metres.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { pose, toXyz, type Size } from '@/lib/geometry';
import type { Aerial, Box, BuildingGeometry, Face, Module, RoofObstacle, Tree, Vec2, Vec3 } from '@/lib/types';

const vec = (p: Vec3) => new THREE.Vector3(...p);

/** Triangulate a planar 3D polygon in its own plane; uv is in metres so textures keep their real size. */
export function polygonGeometry(poly: Vec3[], u?: Vec3, v?: Vec3): THREE.BufferGeometry {
  const pts = poly.map(vec);
  const n = new THREE.Vector3();
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    n.x += (p.y - q.y) * (p.z + q.z);
    n.y += (p.z - q.z) * (p.x + q.x);
    n.z += (p.x - q.x) * (p.y + q.y);
  });
  n.normalize();
  const a = u ? vec(u) : Math.abs(n.z) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1).cross(n).normalize();
  const b = v ? vec(v) : n.clone().cross(a);
  const flat = pts.map((p) => new THREE.Vector2(p.clone().sub(pts[0]).dot(a), p.clone().sub(pts[0]).dot(b)));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => p.toArray()), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(flat.flatMap((p) => p.toArray()), 2));
  g.setIndex(THREE.ShapeUtils.triangulateShape(flat, []).flat());
  g.computeVertexNormals();
  return g;
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let tiles: THREE.CanvasTexture | undefined;
let cells: THREE.CanvasTexture | undefined;
/** Roof tiles, 1.2 m per texture repeat. */
function tileTexture() {
  if (!tiles) {
    tiles = canvasTexture(256, 256, (c) => {
      c.fillStyle = '#a7a7a7';
      c.fillRect(0, 0, 256, 256);
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 4; k++) {
          const x = k * 64;
          const y = r * 64;
          const g = c.createLinearGradient(x, 0, x + 64, 0);
          const s = [238, 226, 244, 232][(r * 3 + k * 5) % 4];
          g.addColorStop(0, `rgb(${s - 60},${s - 60},${s - 60})`);
          g.addColorStop(0.3, `rgb(${s},${s},${s})`);
          g.addColorStop(1, `rgb(${s - 28},${s - 28},${s - 28})`);
          c.fillStyle = g;
          c.fillRect(x + 1, y, 62, 58);
          c.fillStyle = 'rgba(0,0,0,.28)';
          c.fillRect(x, y + 58, 64, 6);
        }
    });
    tiles.repeat.set(1 / 1.2, 1 / 1.4);
  }
  return tiles;
}
function cellTexture() {
  return (cells ??= canvasTexture(
    192,
    288,
    (c) => {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, 192, 288);
      c.strokeStyle = 'rgba(0,0,0,.34)';
      c.lineWidth = 1.5;
      for (let i = 1; i < 6; i++) line(c, i * 32, 0, i * 32, 288);
      for (let i = 1; i < 18; i++) line(c, 0, i * 16, 192, i * 16);
      c.lineWidth = 5;
      line(c, 0, 144, 192, 144);
    },
    false,
  ));
}
function line(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

const ROOF = '#8d4a3a';
const ROOF_SELECTED = '#c58465';
const FLAT = '#b9bec0';

function Roof({ face, selected, onClick }: { face: Face; selected: boolean; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const geo = useMemo(() => polygonGeometry(face.polygon, face.u, face.v), [face]);
  return (
    <mesh geometry={geo} castShadow receiveShadow onClick={onClick}>
      <meshStandardMaterial
        key={String(face.flat)}
        color={face.flat ? (selected ? '#d5c29a' : FLAT) : selected ? ROOF_SELECTED : ROOF}
        map={face.flat ? null : tileTexture()}
        roughness={0.85}
        side={THREE.DoubleSide}
        shadowSide={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** Windows and a door, so a simple block reads as a building. They have no effect on any figure. */
function openings(walls: Vec3[][], business: boolean): { p: Vec3; a: number; w: number; h: number; door: boolean }[] {
  const out: { p: Vec3; a: number; w: number; h: number; door: boolean }[] = [];
  let doors = 0;
  for (const wall of walls) {
    const low = Math.min(...wall.map((p) => p[2]));
    const i = wall.findIndex((p, k) => p[2] < low + 0.05 && wall[(k + 1) % wall.length][2] < low + 0.05);
    if (low > 0.5 || i < 0) continue;
    const [p, q] = [wall[i], wall[(i + 1) % wall.length]];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const top = Math.min(...wall.filter((x) => x[2] > low + 0.5).map((x) => x[2]), 60);
    if (len < 2.6) continue;
    const [dx, dy] = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const step = business ? 4.2 : 2.7;
    const n = Math.max(1, Math.floor((len - 1) / step));
    const floors = Math.max(1, Math.floor((top + 0.3) / 2.8));
    for (let f = 0; f < floors; f++)
      for (let k = 0; k < n; k++) {
        const door = f === 0 && doors === 0 && k === Math.floor(n / 2);
        if (door) doors++;
        const s = (len * (k + 0.5)) / n;
        const [w, h] = door ? [business ? 3 : 1.1, business ? 2.700 : 2.1] : [business ? 2.6 : 1.25, business ? 1.1 : 1.300];
        out.push({ p: [p[0] + dx * s, p[1] + dy * s, door ? h / 2 : f * 2.800 + 1.650], a: Math.atan2(dy, dx), w, h, door });
      }
  }
  return out;
}

export function House({ building, selectedFace, business, onFace }: { building: BuildingGeometry; selectedFace?: string | null; business?: boolean; onFace?: (f: Face, e: ThreeEvent<MouseEvent>) => void }) {
  const walls = useMemo(() => building.walls.map((w) => polygonGeometry(w)), [building.walls]);
  const holes = useMemo(() => openings(building.walls, !!business), [building.walls, business]);
  return (
    <group>
      {walls.map((g, i) => (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial color="#f4f1ea" roughness={0.95} side={THREE.DoubleSide} shadowSide={THREE.DoubleSide} />
        </mesh>
      ))}
      {holes.map((o, i) => (
        <group key={i} position={o.p} rotation={[0, 0, o.a]}>
          <mesh>
            <boxGeometry args={[o.w + 0.16, 0.08, o.h + 0.16]} />
            <meshStandardMaterial color={o.door ? '#3c4c50' : '#ffffff'} />
          </mesh>
          <mesh>
            <boxGeometry args={[o.w, 0.12, o.h]} />
            <meshStandardMaterial color={o.door ? '#56696d' : '#33505c'} roughness={o.door ? 0.7 : 0.15} metalness={o.door ? 0 : 0.3} />
          </mesh>
        </group>
      ))}
      {building.faces.map((f) => (
        <Roof key={f.id} face={f} selected={f.id === selectedFace} onClick={onFace && ((e) => onFace(f, e))} />
      ))}
      {building.neighbours.map((n, i) => (
        <NeighbourHouse key={i} roofs={n.roofs} walls={n.walls} />
      ))}
    </group>
  );
}

function NeighbourHouse({ roofs, walls }: { roofs: Vec3[][]; walls: Vec3[][] }) {
  const geo = useMemo(() => [...roofs.map((p) => ({ g: polygonGeometry(p), c: '#b7a7a0' })), ...walls.map((p) => ({ g: polygonGeometry(p), c: '#dedfdc' }))], [roofs, walls]);
  return (
    <>
      {geo.map(({ g, c }, i) => (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial color={c} roughness={1} side={THREE.DoubleSide} shadowSide={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

const unit = new THREE.BoxGeometry(1, 1, 1);
export function Modules({ faces, modules, size, colors, onPointerDown, solid }: { faces: Map<string, Face>; modules: Module[]; size: Size; colors: (m: Module) => string; onPointerDown?: (m: Module, e: ThreeEvent<PointerEvent>) => void; solid?: boolean }) {
  const frame = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  const shown = useMemo(() => modules.filter((m) => faces.has(m.face)), [modules, faces]);
  // Buffers grow in steps, so adding a module does not rebuild the mesh every time.
  const room = Math.max(32, 2 ** Math.ceil(Math.log2(shown.length + 1)));
  useLayoutEffect(() => {
    const [a, b] = [frame.current, glass.current];
    if (!a || !b) return;
    const m4 = new THREE.Matrix4();
    const c = new THREE.Color();
    shown.forEach((m, i) => {
      const p = pose(faces.get(m.face)!, m, size);
      const [x, y, z] = [vec(p.across), vec(p.slope), vec(p.normal)];
      const at = vec(p.centre);
      a.setMatrixAt(i, m4.makeBasis(x, y, z).scale(new THREE.Vector3(p.w, p.h, 0.035)).setPosition(at));
      b.setMatrixAt(i, m4.makeBasis(x, y, z).scale(new THREE.Vector3(p.w - 0.05, p.h - 0.05, 0.01)).setPosition(at.addScaledVector(z, 0.0185)));
      b.setColorAt(i, c.set(colors(m)));
    });
    for (const mesh of [a, b]) {
      mesh.count = shown.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [shown, faces, size, colors, room]);
  return (
    <>
      <instancedMesh key={`f${room}`} ref={frame} args={[unit, undefined, room]} castShadow receiveShadow frustumCulled={false}>
        <meshStandardMaterial color="#c3cbce" metalness={0.4} roughness={0.5} />
      </instancedMesh>
      <instancedMesh
        key={`g${room}`}
        ref={glass}
        args={[unit, undefined, room]}
        receiveShadow
        frustumCulled={false}
        onClick={solid ? (e) => e.stopPropagation() : undefined}
        onPointerDown={onPointerDown && ((e) => e.instanceId !== undefined && shown[e.instanceId] && onPointerDown(shown[e.instanceId], e))}
      >
        <meshStandardMaterial map={cellTexture()} roughness={0.28} metalness={0.15} />
      </instancedMesh>
    </>
  );
}

export function RoofObstacleMesh({ face, o, selected, onPointerDown }: { face: Face; o: RoofObstacle; selected: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const basis = useMemo(() => new THREE.Matrix4().makeBasis(vec(face.u), vec(face.v), vec(face.n)), [face]);
  const quat = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(basis), [basis]);
  const at = toXyz(face, o.x, o.y);
  const color = selected ? '#ffbf1f' : o.kind === 'chimney' ? '#9b5b48' : o.kind === 'window' ? '#5f8797' : '#8c979b';
  if (o.kind === 'chimney') {
    const depth = o.h * Math.cos((face.pitch * Math.PI) / 180);
    const tall = o.height + o.h;
    return (
      <mesh position={[at[0], at[1], at[2] + o.height - tall / 2]} rotation={[0, 0, Math.atan2(face.u[1], face.u[0])]} castShadow receiveShadow onPointerDown={onPointerDown}>
        <boxGeometry args={[o.w, depth, tall]} />
        <meshStandardMaterial color={color} roughness={0.9} />
      </mesh>
    );
  }
  return (
    <group position={at} quaternion={quat} onPointerDown={onPointerDown}>
      <mesh castShadow={o.height > 0} position={[0, 0, Math.max(0.03, o.height / 2)]}>
        <boxGeometry args={[o.w, o.h, Math.max(0.08, o.height)]} />
        <meshStandardMaterial color={o.kind === 'window' ? '#474f52' : color} roughness={0.6} />
      </mesh>
      {o.kind === 'window' && (
        <mesh position={[0, 0, 0.075]}>
          <boxGeometry args={[o.w - 0.14, o.h - 0.14, 0.02]} />
          <meshStandardMaterial color={color} roughness={0.1} metalness={0.3} />
        </mesh>
      )}
    </group>
  );
}

export function TreeMesh({ tree, selected, onPointerDown }: { tree: Tree; selected?: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const r = Math.min(tree.radius, tree.height / 2);
  return (
    <group position={[tree.x, tree.y, 0]} onPointerDown={onPointerDown}>
      <mesh position={[0, 0, (tree.height - r) / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.2, tree.height - r, 8]} />
        <meshStandardMaterial color="#6d5542" />
      </mesh>
      <mesh position={[0, 0, tree.height - r]} castShadow receiveShadow>
        <icosahedronGeometry args={[r, 2]} />
        <meshStandardMaterial color={selected ? '#ffbf1f' : '#5b8a55'} roughness={1} flatShading />
      </mesh>
    </group>
  );
}

export function BoxMesh({ box, selected, onPointerDown }: { box: Box; selected?: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  return (
    <mesh position={[box.x, box.y, box.height / 2]} rotation={[0, 0, (box.rot * Math.PI) / 180]} castShadow receiveShadow onPointerDown={onPointerDown}>
      <boxGeometry args={[box.w, box.d, box.height]} />
      <meshStandardMaterial color={selected ? '#ffd76e' : '#d3d9da'} roughness={1} />
    </mesh>
  );
}

/** Outline of an area lying on a roof face. */
export function FaceLine({ face, points, color, closed = true }: { face: Face; points: Vec2[]; color: string; closed?: boolean }) {
  const obj = useMemo(() => {
    const p = (closed ? [...points, points[0]] : points).map(([x, y]) => vec(toXyz(face, x, y, 0.06)));
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(p), new THREE.LineBasicMaterial({ color }));
  }, [face, points, color, closed]);
  return <primitive object={obj} />;
}

export function Sun({ azimuth, elevation, reach }: { azimuth: number; elevation: number; reach: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const up = elevation > 0;
  const [a, e] = [(azimuth * Math.PI) / 180, (Math.max(elevation, 1) * Math.PI) / 180];
  const d = reach * 2.5;
  const warm = Math.min(1, Math.max(0, elevation / 25));
  useLayoutEffect(() => {
    const c = light.current?.shadow.camera;
    if (!c) return;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 0.5;
    c.far = reach * 5;
    c.updateProjectionMatrix();
  }, [reach]);
  return (
    <>
      <hemisphereLight args={['#e4f1ff', '#9aa58d', up ? 1.15 : 0.5]} position={[0, 0, 1]} />
      <directionalLight
        ref={light}
        castShadow
        position={[Math.sin(a) * Math.cos(e) * d, Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d]}
        intensity={up ? 1.4 + 1.6 * warm : 0}
        color={new THREE.Color('#ffb066').lerp(new THREE.Color('#fff6e6'), warm)}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
    </>
  );
}

export function Ground({ size }: { size: number }) {
  return (
    <mesh receiveShadow position={[0, 0, -0.02]}>
      <circleGeometry args={[size, 64]} />
      <meshStandardMaterial color="#b9cfa4" roughness={1} />
    </mesh>
  );
}

/** Official aerial image on the ground. Without it (service down) the plain ground stays visible. */
export function AerialGround({ aerial }: { aerial: Aerial }) {
  const [map, setMap] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let live = true;
    new THREE.TextureLoader().load(aerial.url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      if (live) setMap(t);
    });
    return () => {
      live = false;
    };
  }, [aerial.url]);
  if (!map) return null;
  return (
    <mesh receiveShadow position={[0, 0, -0.01]} rotation={[0, 0, (aerial.rotation * Math.PI) / 180]}>
      <planeGeometry args={[aerial.size, aerial.size]} />
      <meshStandardMaterial map={map} roughness={1} />
    </mesh>
  );
}

/** Background as a CSS gradient behind the transparent canvas; follows the height of the sun. */
export function sky(elevation: number): string {
  if (elevation > 12) return 'linear-gradient(180deg, #a9d3ea 0%, #dcedf3 58%, #eef3ea 100%)';
  if (elevation > 0) return 'linear-gradient(180deg, #8fb4cf 0%, #f0d3b4 60%, #f3dfc4 100%)';
  return 'linear-gradient(180deg, #22384d 0%, #4a6278 60%, #6c7d88 100%)';
}
