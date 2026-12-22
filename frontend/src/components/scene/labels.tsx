'use client';

import { Html } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import type { Vec3 } from '@/lib/types';

const pill = 'block rounded-full bg-white px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-ink select-none';

/** Short text on a thin stem that ends at a point of the scene. */
export function Tag({ at, children }: { at: Vec3; children: ReactNode }) {
  return (
    <Html position={at} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <span className="flex -translate-x-1/2 -translate-y-full flex-col items-center drop-shadow-sm">
        <span className={pill}>{children}</span>
        <span className="h-7 w-0.5 bg-white" />
        <span className="-mt-1 size-2 rounded-full bg-white" />
      </span>
    </Html>
  );
}

/** Dimension line with short end marks. `side` points along the end marks. Hidden lines stay in the scene, ready to appear without a pause. */
export function Measure({ from, to, side, shown = true, children }: { from: Vec3; to: Vec3; side: Vec3; shown?: boolean; children: ReactNode }) {
  const bars = useMemo(() => {
    const [a, b, s] = [new THREE.Vector3(...from), new THREE.Vector3(...to), new THREE.Vector3(...side).multiplyScalar(0.35)];
    const up = new THREE.Vector3(0, 1, 0);
    return ([[a, b], [a.clone().sub(s), a.clone().add(s)], [b.clone().sub(s), b.clone().add(s)]] as const).map(([p, q]) => {
      const d = q.clone().sub(p);
      return { at: p.clone().lerp(q, 0.5), length: d.length(), turn: new THREE.Quaternion().setFromUnitVectors(up, d.normalize()) };
    });
  }, [from, to, side]);
  const { gl, scene, camera } = useThree();
  const lines = useRef<THREE.Group>(null);
  useEffect(() => {
    if (lines.current) gl.compile(lines.current, camera, scene);
  }, [gl, scene, camera]);
  return (
    <group ref={lines} visible={shown}>
      {bars.map((b, i) => (
        <mesh key={i} position={b.at} quaternion={b.turn} raycast={() => null}>
          <cylinderGeometry args={[0.035, 0.035, b.length, 6]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
      ))}
      {shown && (
        <Html position={from.map((v, k) => (v + to[k]) / 2) as Vec3} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
          <span className={pill}>{children}</span>
        </Html>
      )}
    </group>
  );
}
