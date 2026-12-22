'use client';

// Trees, hedges and shrubs: many small sprigs of leaves around a dark core, lit as one soft volume.
import type { ThreeEvent } from '@react-three/fiber';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Tree, Vec2 } from '@/lib/types';
import { leaves, random } from './textures';

type Sprig = { at: THREE.Vector3; out: THREE.Vector3; size: number; tone: number };
const tint = (tone: number, warm: number) => [tone * (0.92 + warm * 0.26), tone, tone * (1 - warm * 0.35)];

/** One quad per sprig. All corners share the outward normal, so light falls on the crown, not on single leaves. */
function sprigGeometry(sprigs: Sprig[], seed: number): THREE.BufferGeometry {
  const next = random(seed);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const [q, turn] = [new THREE.Quaternion(), new THREE.Quaternion()];
  const front = new THREE.Vector3(0, 0, 1);
  const p = new THREE.Vector3();
  sprigs.forEach((s, i) => {
    const shade = tint(s.tone, next());
    const face = s.out.clone().add(new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).multiplyScalar(1.5)).normalize();
    q.setFromUnitVectors(front, face).multiply(turn.setFromAxisAngle(front, next() * 6.283));
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      p.set((x * s.size) / 2, (y * s.size) / 2, 0).applyQuaternion(q).add(s.at);
      position.push(p.x, p.y, p.z);
      normal.push(s.out.x, s.out.y, s.out.z);
      uv.push((x + 1) / 2, (y + 1) / 2);
      color.push(...shade);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

/** Crown with radius 1. Its upper half is the ball the calculation uses; below, it runs out towards the trunk. */
function crownGeometry(count: number, seed: number) {
  const next = random(seed);
  const sprigs: Sprig[] = [];
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.39996 + next() * 0.6;
    const r = Math.sqrt(1 - z * z);
    const out = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
    const bump = Math.sin(out.x * 4.1 + seed) * Math.sin(out.y * 3.7 + seed * 2) * Math.cos(out.z * 3.9 + seed);
    const deep = 0.72 + next() * 0.16 + bump * 0.17;
    const at = out.clone().multiplyScalar(deep);
    if (z < 0) at.set(at.x * (1 - 0.22 * z * z), at.y * (1 - 0.22 * z * z), at.z * 1.45);
    sprigs.push({ at, out, size: 0.4 + next() * 0.2, tone: (0.62 + 0.3 * bump + 0.2 * z) * (0.84 + next() * 0.36) + 0.14 });
  }
  return sprigGeometry(sprigs, seed + 1);
}

function hedgeGeometry(length: number, depth: number, height: number, seed: number) {
  const next = random(seed);
  const sprigs: Sprig[] = [];
  const area = 2 * length * height + length * depth + 2 * depth * height;
  for (let i = 0; i < Math.min(2600, area * 15); i++) {
    const side = next();
    const at = new THREE.Vector3((next() - 0.5) * length, (next() - 0.5) * depth, next() * height);
    const out = new THREE.Vector3();
    if (side < (2 * length * height) / area) out.set(0, next() > 0.5 ? 1 : -1, 0.25);
    else if (side < (2 * length * height + length * depth) / area) out.set(0, 0, 1);
    else out.set(next() > 0.5 ? 1 : -1, 0, 0.25);
    if (out.y) at.y = (Math.sign(out.y) * depth) / 2;
    if (out.z === 1) at.z = height;
    if (out.x) at.x = (Math.sign(out.x) * length) / 2;
    sprigs.push({ at, out: out.normalize(), size: 0.42 + next() * 0.18, tone: (0.55 + (0.42 * at.z) / height) * (0.84 + next() * 0.28) });
  }
  return sprigGeometry(sprigs, seed + 1);
}

let shared: THREE.BufferGeometry[] | undefined;
const crowns = () => (shared ??= [crownGeometry(620, 5), crownGeometry(620, 17), crownGeometry(620, 29)]);
let small: THREE.BufferGeometry | undefined;
const shrub = () => (small ??= crownGeometry(130, 41));

/** Leaves are seen from both sides but must not flip their normals, or half of the crown would look dark. */
const steady = (s: { fragmentShader: string }) => {
  s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
};
function Leaves({ geometry, color, castShadow = true, ...p }: { geometry: THREE.BufferGeometry; color: string; castShadow?: boolean; scale?: number; rotation?: [number, number, number]; position?: [number, number, number] }) {
  return (
    <mesh geometry={geometry} castShadow={castShadow} receiveShadow {...p}>
      <meshStandardMaterial map={leaves()} alphaTest={0.42} vertexColors side={THREE.DoubleSide} color={color} roughness={0.78} envMapIntensity={0.75} onBeforeCompile={steady} />
    </mesh>
  );
}

const GREENS = ['#6d8f3a', '#7f9a44', '#5d8236'];

export const TreeMesh = memo(function TreeMesh({ tree, selected, onPointerDown }: { tree: Tree; selected?: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const r = Math.min(tree.radius, tree.height / 2);
  const kind = Math.abs(Math.round(tree.x * 7 + tree.y * 13));
  const stem = tree.height - r;
  const girth = Math.max(0.1, tree.height * 0.024);
  const branches = useMemo(() => [0.4, 2.3, 4.4].map((a, i) => ({ a: a + kind, from: stem - r * (1.25 - i * 0.14) })), [kind, stem, r]);
  return (
    <group position={[tree.x, tree.y, 0]} onPointerDown={onPointerDown}>
      <mesh position={[0, 0, stem / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[girth * 0.62, girth * 1.25, stem, 10]} />
        <meshStandardMaterial color="#6d6456" roughness={1} />
      </mesh>
      {branches.map(({ a, from }) => (
        <mesh key={a} position={[Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24, from + r * 0.24]} rotation={new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a), Math.sin(a), 1).normalize()))} castShadow>
          <cylinderGeometry args={[girth * 0.25, girth * 0.5, r * 0.7, 6]} />
          <meshStandardMaterial color="#6d6456" roughness={1} />
        </mesh>
      ))}
      <mesh position={[0, 0, stem - r * 0.1]} scale={[r * 0.66, r * 0.66, r * 0.8]} castShadow>
        <icosahedronGeometry args={[1, 2]} />
        <meshStandardMaterial color="#33501f" roughness={1} envMapIntensity={0.4} />
      </mesh>
      <Leaves geometry={crowns()[kind % 3]} position={[0, 0, stem]} scale={r} rotation={[0, 0, kind]} color={GREENS[kind % 3]} />
      {selected && (
        <mesh position={[0, 0, 0.05]} raycast={() => null}>
          <ringGeometry args={[r + 0.1, r + 0.32, 48]} />
          <meshBasicMaterial color="#ffd11a" toneMapped={false} />
        </mesh>
      )}
    </group>
  );
});

export function Hedge({ from, to, height = 1.3, depth = 0.8 }: { from: [number, number]; to: [number, number]; height?: number; depth?: number }) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const geometry = useMemo(() => hedgeGeometry(length, depth, height, Math.round(length * 10)), [length, depth, height]);
  return (
    <group position={[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0]} rotation={[0, 0, Math.atan2(to[1] - from[1], to[0] - from[0])]}>
      <mesh position={[0, 0, height / 2]} castShadow>
        <boxGeometry args={[length - 0.1, depth - 0.1, height]} />
        <meshStandardMaterial color="#2f4a20" roughness={1} />
      </mesh>
      <Leaves geometry={geometry} color="#5f8a3a" />
    </group>
  );
}

export function Shrub({ at, r, color = '#6c9440' }: { at: [number, number]; r: number; color?: string }) {
  return (
    <group position={[at[0], at[1], r * 0.72]}>
      <mesh scale={r * 0.72}>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial color="#334c22" roughness={1} />
      </mesh>
      <Leaves geometry={shrub()} scale={r} rotation={[0, 0, at[0] * 3]} color={color} />
    </group>
  );
}

/** Rows of trees and small woods in the fields around the plot, in one draw call. */
export const Woods = memo(function Woods() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const trees = useMemo(() => {
    const next = random(53);
    // From, to (metres east and north), number of trees, spread and size.
    const rows: [Vec2, Vec2, number, number, number][] = [
      [[-210, 62], [-62, 38], 13, 3, 3],
      [[-150, 176], [30, 138], 26, 7, 4.2],
      [[52, 118], [190, 92], 16, 5, 3.6],
      [[-260, 150], [-190, 215], 22, 26, 5],
      [[110, 190], [210, 230], 24, 26, 5],
      [[82, 30], [128, -70], 9, 4, 3],
      [[-108, -30], [-150, -130], 9, 4, 3.2],
      [[-60, -170], [90, -190], 20, 8, 4],
    ];
    return rows.flatMap(([a, b, count, spread, size]) =>
      Array.from({ length: count }, (_, i) => {
        const k = (i + next() * 0.7) / count;
        const r = size * (0.62 + next() * 0.62);
        return { x: a[0] + (b[0] - a[0]) * k + (next() - 0.5) * spread, y: a[1] + (b[1] - a[1]) * k + (next() - 0.5) * spread * 2, r, tall: 1 + next() * 0.5, tone: 0.74 + next() * 0.4, turn: next() * 6 };
      }),
    );
  }, []);
  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 0, 1);
    trees.forEach((t, i) => {
      m.setMatrixAt(i, m4.compose(new THREE.Vector3(t.x, t.y, t.r * t.tall * 1.2), q.setFromAxisAngle(up, t.turn), new THREE.Vector3(t.r, t.r, t.r * t.tall)));
      m.setColorAt(i, new THREE.Color('#66803a').multiplyScalar(t.tone));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [trees]);
  return (
    <instancedMesh ref={mesh} args={[shrub(), undefined, trees.length]} raycast={() => null} frustumCulled={false}>
      <meshStandardMaterial map={leaves()} alphaTest={0.35} vertexColors side={THREE.DoubleSide} roughness={0.9} envMapIntensity={0.7} onBeforeCompile={steady} />
    </instancedMesh>
  );
});
