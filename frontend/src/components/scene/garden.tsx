'use client';

// Plot, fields and horizon around the house. All of it is scenery: it is not part of the design and throws no shade on it.
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Box, BuildingGeometry, Vec2 } from '@/lib/types';
import type { Style } from '@/lib/geometry';
import { doorsOf, plate } from './building';
import { Hedge, Shrub, Woods } from './foliage';
import { daylight, LAST, matt } from './sky';
import { fields, gravel, lawn, paving, plaster, random } from './textures';
import { Vehicle, type Kind } from './vehicles';

const UP = new THREE.Vector3(0, 0, 1);

function Patch({ ring, z, order, children }: { ring: Vec2[]; z: number; order?: number; children: React.ReactNode }) {
  const geometry = useMemo(() => plate(ring.map((p) => new THREE.Vector2(...p)), [], (p) => new THREE.Vector3(p.x, p.y, z), UP), [ring, z]);
  return (
    <mesh geometry={geometry} renderOrder={order} receiveShadow raycast={() => null}>
      {children}
    </mesh>
  );
}

interface Plot {
  /** Turns plot coordinates (x along the longest wall) into the engine's. */
  place: (x: number, y: number) => Vec2;
  /** Half length and half depth of the building. */
  hx: number;
  hy: number;
}

function plotOf(footprint: Vec2[]): Plot {
  const edges = footprint.map((p, i) => [footprint[(i + 1) % footprint.length][0] - p[0], footprint[(i + 1) % footprint.length][1] - p[1]]);
  const [dx, dy] = edges.reduce((a, b) => (Math.hypot(b[0], b[1]) > Math.hypot(a[0], a[1]) + 0.01 ? b : a));
  let a = Math.atan2(dy, dx);
  while (a > Math.PI / 4) a -= Math.PI / 2;
  while (a < -Math.PI / 4) a += Math.PI / 2;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const own = footprint.map(([x, y]) => [x * c + y * s, -x * s + y * c]);
  const [x0, x1, y0, y1] = [Math.min(...own.map((p) => p[0])), Math.max(...own.map((p) => p[0])), Math.min(...own.map((p) => p[1])), Math.max(...own.map((p) => p[1]))];
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  return { hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, place: (x, y) => [(x + mx) * c - (y + my) * s, (x + mx) * s + (y + my) * c] };
}

function rounded(x0: number, y0: number, x1: number, y1: number, r: number, place: Plot['place']): Vec2[] {
  return [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]].flatMap(([cx, cy, from]) =>
    [0, 1, 2, 3, 4].map((k) => {
      const a = ((from + k * 22.5) * Math.PI) / 180;
      return place(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }),
  );
}

export const Garden = memo(function Garden({ building, party, boxes, style }: { building: BuildingGeometry; party?: number[]; boxes: Box[]; style: Style }) {
  const plot = useMemo(() => plotOf(building.footprint), [building.footprint]);
  const doors = useMemo(() => doorsOf(building, style, party), [building, style, party]);
  const free = ([x, y]: Vec2, r: number) => boxes.every((b) => Math.hypot(b.x - x, b.y - y) > Math.hypot(b.w, b.d) / 2 + r);
  return style === 'business' ? <Yard plot={plot} free={free} /> : <Lawn plot={plot} doors={doors} free={free} />;
});

type Doors = ReturnType<typeof doorsOf>;

function Lawn({ plot, doors, free }: { plot: Plot; doors: Doors; free: (p: Vec2, r: number) => boolean }) {
  const { place, hx, hy } = plot;
  const [x, y] = [hx + 9, hy + 9.5];
  const ground = useMemo(() => rounded(-x, -y, x, y, 1.2, place), [x, y, place]);
  const strip = useMemo(() => rounded(-hx - 0.55, -hy - 0.55, hx + 0.55, hy + 0.55, 0.1, place), [hx, hy, place]);
  const entrance = doors.find((d) => d.kind === 'door');
  const terrace = doors.filter((d) => d.kind === 'terrace');
  const run = (d: Doors[number], half: number, from: number, to: number): Vec2[] => {
    const right: Vec2 = [-d.out[1], d.out[0]];
    return [[-half, from], [half, from], [half, to], [-half, to]].map(([a, b]) => [d.at[0] - right[0] * a + d.out[0] * b, d.at[1] - right[1] * a + d.out[1] * b] as Vec2).reverse();
  };
  const sit = terrace.length ? { ...terrace[0], at: [0, 1].map((k) => terrace.reduce((s, d) => s + d.at[k], 0) / terrace.length) as Vec2 } : null;
  const wide = sit ? terrace.length * 1.4 + 1.6 : 0;
  const hedges = (
    [
      [[-x + 0.7, -y + 5], [-x + 0.7, y - 0.7]],
      [[-x + 1.1, y - 0.7], [x - 1.1, y - 0.7]],
      [[x - 0.7, y - 0.7], [x - 0.7, 2.6]],
      [[x - 0.7, -2.6], [x - 0.7, -y + 5]],
    ] as [Vec2, Vec2][]
  ).map(([a, b]) => [place(...a), place(...b)] as [Vec2, Vec2]);
  const beds: [number, number, number, string?][] = [
    [-hx - 1.2, -hy + 0.4, 0.62], [-hx - 1.35, -hy + 1.7, 0.5, '#86a04a'], [-hx - 1.1, hy - 0.9, 0.7], [hx + 1.15, hy - 0.5, 0.66, '#7d9a45'],
    [hx + 1.2, -hy + 0.5, 0.55, '#8aa24e'], [-wide - 0.9, -hy - 1.1, 0.58], [wide + 0.9, -hy - 1.1, 0.6, '#7f9c47'], [-x + 2, -y + 2.2, 0.9], [-x + 3.4, -y + 1.7, 0.62, '#8aa24e'], [x - 2, -y + 2.4, 0.8, '#7d9a45'],
  ];
  return (
    <group>
      <Patch ring={ground} z={-0.03} order={LAST.lawn}>
        <meshLambertMaterial map={lawn()} onBeforeCompile={matt} />
      </Patch>
      <Patch ring={strip} z={-0.012}>
        <meshStandardMaterial {...gravel()} color="#d6d1c6" roughness={1} />
      </Patch>
      {entrance && (
        <Patch ring={run(entrance, 0.85, 0.2, 9 - 0.2)} z={0.004}>
          <meshStandardMaterial {...paving()} color="#d9d5cb" roughness={0.95} />
        </Patch>
      )}
      {sit && (
        <Patch ring={run(sit, wide, 0.05, 4.2)} z={0.012}>
          <meshStandardMaterial {...paving()} color="#e6e0d4" roughness={0.95} />
        </Patch>
      )}
      {hedges.map(([a, b], i) => free([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], Math.hypot(a[0] - b[0], a[1] - b[1]) / 2) && <Hedge key={i} from={a} to={b} height={1.15} />)}
      {beds.map(([a, b, r, color], i) => free(place(a, b), r) && <Shrub key={i} at={place(a, b)} r={r} color={color} />)}
    </group>
  );
}

/** Bay, model, paint, and whether it is parked nose first. */
const PARKED: [number, Kind, string, boolean][] = [
  [0, 'van', '#eef0ec', false], [1, 'van', '#eef0ec', false], [3, 'car', '#66757c', true], [4, 'car', '#e2e4e1', false], [7, 'car', '#8d3a30', true], [9, 'car', '#2f3a40', true], [10, 'car', '#c3c7c5', true],
];

function Yard({ plot, free }: { plot: Plot; free: (p: Vec2, r: number) => boolean }) {
  const { place, hx, hy } = plot;
  const [x, y] = [hx + 13, hy + 17];
  const grass = useMemo(() => rounded(-x - 7, -y - 7, x + 7, y + 7, 3, place), [x, y, place]);
  const tar = useMemo(() => rounded(-x, -y, x, y, 2.5, place), [x, y, place]);
  const n = Math.min(14, Math.floor((2 * hx - 2) / 2.6));
  const bays = useMemo(
    () =>
      Array.from({ length: n + 1 }, (_, i): Vec2[] => {
        const a = -(n * 2.6) / 2 + i * 2.6;
        return [place(a - 0.06, -y + 1.5), place(a + 0.06, -y + 1.5), place(a + 0.06, -y + 6.5), place(a - 0.06, -y + 6.5)];
      }),
    [n, y, place],
  );
  const turn = useMemo(() => Math.atan2(place(1, 0)[1] - place(0, 0)[1], place(1, 0)[0] - place(0, 0)[0]), [place]);
  const trees = useMemo(() => Array.from({ length: 9 }, (_, i) => place(-x + 1 + ((2 * x - 2) * i) / 8, -y - 3.4)), [x, y, place]);
  return (
    <group>
      <Patch ring={grass} z={-0.035} order={LAST.lawn}>
        <meshLambertMaterial map={lawn()} onBeforeCompile={matt} />
      </Patch>
      <Patch ring={tar} z={-0.015}>
        <meshStandardMaterial {...plaster()} color="#7d8080" roughness={0.96} />
      </Patch>
      {bays.map((ring, i) => (
        <Patch key={i} ring={ring} z={0.002}>
          <meshStandardMaterial color="#eceeea" roughness={0.9} />
        </Patch>
      ))}
      {PARKED.map(([bay, kind, paint, nose]) => {
        const at = place(-(n * 2.6) / 2 + (bay + 0.5) * 2.6, -y + 4.2);
        return bay < n && free(at, 3) && <Vehicle key={bay} at={at} turn={turn + (nose ? Math.PI : 0)} kind={kind} paint={paint} />;
      })}
      {trees.map((p, i) => free(p, 1.4) && <Shrub key={i} at={p} r={1.25} color={i % 2 ? '#7d9a45' : undefined} />)}
    </group>
  );
}

/** Hills and woods on the horizon, drawn once on a ring around the scene. The lower edge fades into the haze. */
const horizon = (() => {
  let made: THREE.CanvasTexture | undefined;
  return () => {
    if (made) return made;
    const [w, h] = [4096, 256];
    const el = document.createElement('canvas');
    el.width = w;
    el.height = h;
    const c = el.getContext('2d')!;
    const next = random(131);
    // Colour at the crest and at the foot, height, swing and roughness as shares of the picture.
    const layers: [string, string, number, number, number][] = [
      ['#b3c8d4', '#bccfd3', 0.72, 0.17, 0],
      ['#9fb9bd', '#adc3bb', 0.53, 0.13, 0.006],
      ['#8ba691', '#a3b99c', 0.36, 0.09, 0.02],
      ['#7f9b73', '#a3b99c', 0.24, 0.05, 0.04],
    ];
    for (const [crest, foot, base, swing, rough] of layers) {
      const wave = Array.from({ length: 7 }, (_, i) => ({ n: 2 + i * 3 + Math.floor(next() * 3), p: next() * 6.283, a: 1 / (1 + i * 0.75) }));
      const sum = wave.reduce((s, x) => s + x.a, 0);
      const g = c.createLinearGradient(0, h * (1 - base - swing), 0, h);
      g.addColorStop(0, crest);
      g.addColorStop(1, foot);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h);
      let bump = 0;
      for (let x = 0; x <= w; x += 2) {
        const v = wave.reduce((s, q) => s + q.a * Math.sin((x / w) * Math.PI * 2 * q.n + q.p), 0) / sum;
        bump = bump * 0.72 + next() * 0.28;
        c.lineTo(x, h * (1 - base - swing * v * 1.6 - rough * bump * 1.6));
      }
      c.lineTo(w, h);
      c.fill();
    }
    c.globalCompositeOperation = 'destination-out';
    const fade = c.createLinearGradient(0, h * 0.8, 0, h);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = fade;
    c.fillRect(0, h * 0.8, w, h * 0.2);
    made = new THREE.CanvasTexture(el);
    made.colorSpace = THREE.SRGBColorSpace;
    made.wrapS = THREE.RepeatWrapping;
    return made;
  };
})();

/** 1 while the rapeseed flowers, 0 for the rest of the year. */
const flowering = (day: number) => Math.max(0, Math.min(1, (day - 98) / 12, (158 - day) / 12));

export function Countryside({ elevation, day, open }: { elevation: number; day: number; open: boolean }) {
  const light = daylight(elevation);
  const strength = Math.min(1, 0.16 + light.direct / 4);
  const tint = new THREE.Color('#ffffff').lerp(light.horizon, 0.3).multiplyScalar(strength);
  const bloom = useRef({ value: 1 });
  useEffect(() => {
    bloom.current.value = flowering(day);
  }, [day]);
  // Only the rapeseed in the texture has more red than green. Outside its season the shader turns it into stubble.
  const seasons = useCallback((shader: THREE.WebGLProgramParametersWithUniforms) => {
    matt(shader);
    shader.uniforms.bloom = bloom.current;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float bloom;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat rape = smoothstep(0.05, 0.12, diffuseColor.r - diffuseColor.g) * (1.0 - bloom);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.56, 0.25) * diffuseColor.g, rape);');
  }, []);
  return (
    <group>
      <mesh receiveShadow renderOrder={LAST.fields} position={[0, 0, -0.07]} raycast={() => null}>
        <circleGeometry args={[600, 72]} />
        <meshLambertMaterial map={open ? fields() : null} color={open ? '#ffffff' : '#9aa889'} onBeforeCompile={seasons} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 24]} raycast={() => null}>
        <cylinderGeometry args={[520, 520, 62, 72, 1, true]} />
        <meshBasicMaterial map={horizon()} color={tint} side={THREE.BackSide} transparent depthWrite={false} fog={false} />
      </mesh>
      {open && <Woods />}
    </group>
  );
}
