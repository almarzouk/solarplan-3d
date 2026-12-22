'use client';

// Parked vans and cars. Each one is a single mesh with its colours in the vertices, so a full car park stays cheap to draw.
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '@/lib/types';

interface Model {
  width: number;
  /** Positions along the car, measured from the rear bumper: wheels, outline (from the rear, over the roof, to the front) and glass. */
  wheels: [number, number];
  body: Vec2[];
  side: Vec2[];
  panes: [Vec2, Vec2][];
  stripe?: boolean;
}

const MODELS = {
  van: {
    width: 1.98,
    wheels: [1.02, 4.32],
    body: [[0, 0.34], [0, 2.1], [0.12, 2.24], [3.55, 2.24], [3.72, 2.18], [4.5, 1.32], [5.16, 1.08], [5.3, 0.9], [5.3, 0.34]],
    side: [[3.3, 1.34], [3.3, 1.96], [3.66, 1.96], [4.24, 1.34]],
    panes: [[[3.76, 2.14], [4.46, 1.37]]],
    stripe: true,
  },
  car: {
    width: 1.8,
    wheels: [0.78, 3.42],
    body: [[0, 0.3], [0.02, 0.8], [0.14, 1.0], [0.52, 1.4], [0.95, 1.49], [2.05, 1.47], [2.3, 1.41], [3.05, 0.98], [3.95, 0.82], [4.2, 0.66], [4.25, 0.3]],
    side: [[0.6, 1.0], [0.84, 1.34], [1.05, 1.39], [2.08, 1.37], [2.74, 1.0]],
    panes: [[[2.36, 1.37], [2.99, 1.01]], [[0.19, 1.05], [0.49, 1.36]]],
  },
} satisfies Record<string, Model>;

export type Kind = keyof typeof MODELS;

function painted(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const { r, g: green, b } = new THREE.Color(color);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [r, green, b]).flat(), 3));
  g.deleteAttribute('uv');
  return g;
}

const made = new Map<string, THREE.BufferGeometry>();

function vehicle(kind: Kind, paint: string): THREE.BufferGeometry {
  const known = made.get(kind + paint);
  if (known) return known;
  const { width, wheels, body, side, panes, stripe }: Model = MODELS[kind];
  const length = body[body.length - 1][0];
  const bevel = 0.09;
  const outline = new THREE.Shape(body.map((p) => new THREE.Vector2(...p)));
  for (const x of [...wheels].reverse()) outline.absarc(x, 0.32, 0.39, 0, Math.PI, false);
  const block = (x: number, z: number, y: number, [l, h, w]: number[], color: string, turn = 0) => painted(new THREE.BoxGeometry(l, h, w).rotateZ(turn).translate(x, z, y), color);
  const both = (make: (sign: number) => THREE.BufferGeometry) => [make(-1), make(1)];
  const parts = [
    painted(
      toCreasedNormals(new THREE.ExtrudeGeometry(outline, { depth: width - 2 * bevel, bevelThickness: bevel, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 2, curveSegments: 7 }).translate(0, 0, bevel - width / 2), 0.7),
      paint,
    ),
    painted(new THREE.ExtrudeGeometry(new THREE.Shape(side.map((p) => new THREE.Vector2(...p))), { depth: width + 0.012, bevelEnabled: false }).translate(0, 0, -width / 2 - 0.006), '#1c2529'),
    ...panes.map(([a, b]) => {
      const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
      return block((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, [Math.hypot(b[0] - a[0], b[1] - a[1]), 0.04, width - 0.34], '#1c2529', turn);
    }),
    ...wheels.flatMap((x) =>
      both((s) =>
        mergeGeometries([
          painted(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 20).rotateX(Math.PI / 2).translate(x, 0.32, s * (width / 2 - 0.13)), '#17191a'),
          painted(new THREE.CylinderGeometry(0.2, 0.2, 0.235, 14).rotateX(Math.PI / 2).translate(x, 0.32, s * (width / 2 - 0.13)), '#a9afb0'),
        ]),
      ),
    ),
    ...both((s) => block(length - 0.03, kind === 'van' ? 0.84 : 0.64, s * (width / 2 - 0.3), [0.08, 0.15, 0.34], '#f3f5ee')),
    ...both((s) => block(0.02, kind === 'van' ? 1.0 : 0.82, s * (width / 2 - 0.2), [0.08, 0.3, 0.16], '#a32f26')),
    block(length / 2, 0.32, 0, [length - 0.5, 0.16, width - 0.3], '#17191a'),
    ...(stripe ? both((s) => block(1.6, 1.2, s * (width / 2), [2.9, 0.26, 0.014], '#ffd11a')) : []),
  ];
  // From side view (length, height, width) to the engine's axes: the front looks along +y.
  const g = mergeGeometries(parts).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  g.translate(0, -length / 2, 0);
  made.set(kind + paint, g);
  return g;
}

export function Vehicle({ at, turn, kind, paint }: { at: Vec2; turn: number; kind: Kind; paint: string }) {
  const geometry = useMemo(() => vehicle(kind, paint), [kind, paint]);
  return (
    <mesh geometry={geometry} position={[at[0], at[1], 0]} rotation={[0, 0, turn]} castShadow receiveShadow raycast={() => null} dispose={null}>
      <meshStandardMaterial vertexColors roughness={0.38} metalness={0.08} />
    </mesh>
  );
}
