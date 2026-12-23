'use client';

import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { Aerial } from '@/lib/types';
import { LAST, matt } from './sky';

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
    <mesh receiveShadow renderOrder={LAST.lawn} position={[0, 0, -0.01]} rotation={[0, 0, (aerial.rotation * Math.PI) / 180]}>
      <planeGeometry args={[aerial.size, aerial.size]} />
      <meshLambertMaterial map={map} onBeforeCompile={matt} />
    </mesh>
  );
}
