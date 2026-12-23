'use client';

// The building and everything on or next to it. Coordinates are the engine's: x east, y north, z up, in metres.
import type { ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { toXyz } from '@/lib/geometry';
import type { Box, BuildingGeometry, Face, RoofObstacle, Vec2, Vec3 } from '@/lib/types';
import { boxGeometry, buildMeshes, GENTLE, neighbourMeshes, plate, type BuildingMeshes, type Style } from './building';
import { bricks, cladding, plaster, room, sheeting, stripes, tiles, type Surface } from './textures';

const vec = (p: Vec3) => new THREE.Vector3(...p);
const ignore = () => null;
const HIGHLIGHT = '#ffc400';

const LOOK = {
  home: { wall: '#f1ebdf', plinth: '#a39d91', frame: '#f8f7f2', door: '#3f4a45', edge: '#ece7dc', metal: '#8a8f8f', roof: '#9d5a45', flat: '#c9ccc8' },
  business: { wall: '#e4e7e6', plinth: '#8f9492', frame: '#3b4346', door: '#3b4346', edge: '#c3c9c9', metal: '#5e686b', roof: '#8d9698', flat: '#c4c8c5' },
  official: { wall: '#eee9de', plinth: '#a09b91', frame: '#f8f7f2', door: '#46504b', edge: '#dcd8ce', metal: '#8b9294', roof: '#965a47', flat: '#bfc3c0' },
};

/** A look can be changed for one building, for example a grey roof under modules in the colours of their yield. */
export interface Finish {
  roof?: string;
}

function dispose(m: BuildingMeshes) {
  Object.values(m.parts).forEach((g) => g.dispose());
  m.roofs.forEach((r) => r.surface.dispose());
}

export function House({ building, party, style, elevation = 45, finish, selectedFace, onFace }: { building: BuildingGeometry; party?: number[]; style: Style; elevation?: number; finish?: Finish; selectedFace?: string | null; onFace?: (f: Face, e: ThreeEvent<MouseEvent>) => void }) {
  const meshes = useMemo(() => buildMeshes(building, style, party), [building, style, party]);
  useEffect(() => () => dispose(meshes), [meshes]);
  const look = LOOK[style];
  const { parts, roofs } = meshes;
  const skin: Surface = style === 'business' && building.height > 3.6 ? cladding() : plaster();
  // Lamps go on when the sun is about to set.
  const night = Math.min(1, Math.max(0, (4 - elevation) / 8));
  return (
    <group>
      <mesh geometry={parts.wall} castShadow receiveShadow raycast={ignore}>
        <meshStandardMaterial {...skin} color={look.wall} roughness={0.92} side={THREE.DoubleSide} shadowSide={THREE.DoubleSide} />
      </mesh>
      <Part geometry={parts.plinth} color={look.plinth} roughness={0.95} />
      <Part geometry={parts.frame} color={look.frame} roughness={0.5} />
      <Part geometry={parts.door} color={look.door} roughness={0.55} />
      <Part geometry={parts.edge} color={look.edge} roughness={0.8} shadow />
      <Part geometry={parts.metal} color={look.metal} roughness={0.55} metalness={0.15} shadow />
      {parts.ridge && (
        <mesh geometry={parts.ridge} castShadow receiveShadow raycast={ignore}>
          <meshStandardMaterial color={new THREE.Color(finish?.roof ?? look.roof).multiplyScalar(0.72)} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
      )}
      {parts.glass && (
        <mesh geometry={parts.glass} receiveShadow raycast={ignore}>
          <meshStandardMaterial map={room().day} roughness={0.06} envMapIntensity={1.5} />
        </mesh>
      )}
      {parts.lit && (
        <mesh geometry={parts.lit} receiveShadow raycast={ignore}>
          <meshStandardMaterial map={room().day} roughness={0.06} envMapIntensity={1.5} emissiveMap={room().night} emissive="#ffffff" emissiveIntensity={night * 1.25} />
        </mesh>
      )}
      {roofs.map(({ face, surface }) => {
        const metal = face.flat || (style === 'business' && face.pitch < GENTLE) || face.pitch < 9;
        const cover = !metal ? tiles() : face.flat ? sheeting() : cladding();
        const selected = face.id === selectedFace;
        return (
          <group key={face.id}>
            <mesh geometry={surface} castShadow receiveShadow raycast={ignore}>
              <meshStandardMaterial key={`${metal}${face.flat}`} {...cover} color={face.flat ? look.flat : (finish?.roof ?? (metal ? LOOK.business.roof : look.roof))} emissive={selected ? HIGHLIGHT : '#000000'} emissiveIntensity={selected ? 0.2 : 0} roughness={metal ? 0.7 : 0.82} metalness={metal && !face.flat ? 0.25 : 0} shadowSide={THREE.DoubleSide} />
            </mesh>
            {onFace && <Target face={face} onClick={(e) => onFace(face, e)} />}
          </group>
        );
      })}
    </group>
  );
}

/** Clicks count on the exact roof area of the calculation, not on the drawn overhang. */
function Target({ face, onClick }: { face: Face; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const geometry = useMemo(() => {
    const [o, u, v] = [vec(face.origin), vec(face.u), vec(face.v)];
    return plate(face.outline.map((p) => new THREE.Vector2(...p)), [], (p) => o.clone().addScaledVector(u, p.x).addScaledVector(v, p.y), vec(face.n));
  }, [face]);
  return (
    <mesh geometry={geometry} onClick={onClick} visible={false}>
      <meshBasicMaterial side={THREE.DoubleSide} />
    </mesh>
  );
}

function Part({ geometry, shadow, ...material }: { geometry?: THREE.BufferGeometry; shadow?: boolean; color: string; roughness: number; metalness?: number }) {
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} castShadow={shadow} receiveShadow raycast={ignore}>
      <meshStandardMaterial {...material} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Real buildings around an official one: plain, so the own house stays the subject. */
export function Neighbours({ building }: { building: BuildingGeometry }) {
  const meshes = useMemo(() => neighbourMeshes(building), [building]);
  useEffect(() => () => Object.values(meshes).forEach((g) => g.dispose()), [meshes]);
  const looks = [
    [meshes.tiled, tiles(), '#b98d7c', 0.95],
    [meshes.metal, cladding(), '#9aa3a5', 0.8],
    [meshes.flat, sheeting(), '#b9bdb8', 0.95],
    [meshes.plaster, plaster(), '#dcd9d1', 1],
    [meshes.panels, cladding(), '#d6dad9', 0.95],
  ] as const;
  return looks.map(
    ([geometry, skin, color, roughness], i) =>
      geometry && (
        <mesh key={i} geometry={geometry} castShadow receiveShadow raycast={ignore}>
          <meshStandardMaterial {...skin} color={color} roughness={roughness} side={THREE.DoubleSide} shadowSide={THREE.DoubleSide} />
        </mesh>
      ),
  );
}

export const RoofObstacleMesh = memo(function RoofObstacleMesh({ face, o, selected, onPointerDown }: { face: Face; o: RoofObstacle; selected: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const quat = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(vec(face.u), vec(face.v), vec(face.n))), [face]);
  const at = toXyz(face, o.x, o.y);
  const glow = { emissive: selected ? HIGHLIGHT : '#000000', emissiveIntensity: selected ? 0.45 : 0 };
  const flashing = (
    <mesh position={at} quaternion={quat} receiveShadow>
      <boxGeometry args={[o.w + 0.26, o.h + 0.26, 0.05]} />
      <meshStandardMaterial color="#7d8689" metalness={0.6} roughness={0.5} {...glow} />
    </mesh>
  );
  if (o.kind === 'chimney') {
    const depth = o.h * Math.cos((face.pitch * Math.PI) / 180);
    const tall = o.height + o.h;
    const top = at[2] + o.height;
    return (
      <group onPointerDown={onPointerDown}>
        {flashing}
        <group position={[at[0], at[1], top]} rotation={[0, 0, Math.atan2(face.u[1], face.u[0])]}>
          <Bricks w={o.w} d={depth} h={tall} glow={glow} />
          <mesh position={[0, 0, -0.04]} castShadow receiveShadow>
            <boxGeometry args={[o.w + 0.12, depth + 0.12, 0.08]} />
            <meshStandardMaterial color="#b9b6ae" roughness={0.9} {...glow} />
          </mesh>
          <mesh position={[0, 0, 0.004]}>
            <planeGeometry args={[o.w * 0.5, depth * 0.5]} />
            <meshBasicMaterial color="#1c1a18" />
          </mesh>
        </group>
      </group>
    );
  }
  if (o.kind === 'window')
    return (
      <group onPointerDown={onPointerDown}>
        {flashing}
        <group position={at} quaternion={quat}>
          <mesh position={[0, 0, 0.05]} castShadow receiveShadow>
            <boxGeometry args={[o.w, o.h, 0.11]} />
            <meshStandardMaterial color="#454d51" metalness={0.4} roughness={0.5} {...glow} />
          </mesh>
          <mesh position={[0, 0, 0.108]}>
            <planeGeometry args={[o.w - 0.16, o.h - 0.2]} />
            <meshStandardMaterial map={room().day} roughness={0.05} envMapIntensity={1.7} />
          </mesh>
        </group>
      </group>
    );
  return (
    <group position={at} quaternion={quat} onPointerDown={onPointerDown}>
      <mesh castShadow={o.height > 0} receiveShadow position={[0, 0, Math.max(0.03, o.height / 2)]}>
        <boxGeometry args={[o.w, o.h, Math.max(0.06, o.height)]} />
        <meshStandardMaterial map={stripes()} roughness={0.8} {...glow} />
      </mesh>
    </group>
  );
});

function Bricks({ w, d, h, glow }: { w: number; d: number; h: number; glow: { emissive: string; emissiveIntensity: number } }) {
  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(w, d, h).translate(0, 0, -h / 2 - 0.06);
    // Texture coordinates in metres on every side, so bricks keep their size.
    const [p, n, uv] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('uv')];
    for (let i = 0; i < p.count; i++) uv.setXY(i, Math.abs(n.getX(i)) > 0.5 ? p.getY(i) : p.getX(i), Math.abs(n.getZ(i)) > 0.5 ? p.getY(i) : p.getZ(i));
    return g;
  }, [w, d, h]);
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial {...bricks()} roughness={0.95} {...glow} />
    </mesh>
  );
}

/** Something next to the house that throws shade: drawn as a plain building when it is large enough for one. */
export function BoxMesh({ box, elevation, selected, onPointerDown }: { box: Box; elevation?: number; selected?: boolean; onPointerDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const building = useMemo(() => boxGeometry(box.w, box.d, box.height), [box.w, box.d, box.height]);
  const real = box.height >= 2.4 && Math.min(box.w, box.d) >= 2.4;
  return (
    <group position={[box.x, box.y, 0]} rotation={[0, 0, (box.rot * Math.PI) / 180]}>
      {real && <House building={building} style="official" elevation={elevation} />}
      <mesh position={[0, 0, box.height / 2]} castShadow={!real} receiveShadow={!real} visible={!real || selected} onPointerDown={onPointerDown}>
        <boxGeometry args={real ? [box.w + 0.1, box.d + 0.1, box.height + 0.1] : [box.w, box.d, box.height]} />
        <meshStandardMaterial color={selected ? HIGHLIGHT : '#d9d6cd'} roughness={1} transparent={real} opacity={real ? 0.35 : 1} />
      </mesh>
    </group>
  );
}

/** Line on a roof face; a thin strip instead of a one-pixel line, so it can be seen on every screen. */
export function FaceLine({ face, points, color, width = 0.05, closed = true }: { face: Face; points: Vec2[]; color: string; width?: number; closed?: boolean }) {
  const geometry = useMemo(() => {
    const position: number[] = [];
    const index: number[] = [];
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const [a, b] = [points[i], points[(i + 1) % points.length]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dy] = [(((b[0] - a[0]) / l) * width) / 2, (((b[1] - a[1]) / l) * width) / 2];
      const k = position.length / 3;
      for (const [x, y] of [[a[0] - dx + dy, a[1] - dy - dx], [b[0] + dx + dy, b[1] + dy - dx], [b[0] + dx - dy, b[1] + dy + dx], [a[0] - dx - dy, a[1] - dy + dx]]) position.push(...toXyz(face, x, y, 0.05));
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setIndex(index);
    return g;
  }, [face, points, width, closed]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} raycast={ignore}>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}
