'use client';

import type { ThreeEvent } from '@react-three/fiber';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { pose, type Size } from '@/lib/geometry';
import type { Face, Module, Vec3 } from '@/lib/types';
import { cells } from './textures';

const vec = (p: Vec3) => new THREE.Vector3(...p);
const unit = new THREE.BoxGeometry(1, 1, 1);

/** Adds the cell pattern over the colour of each module. */
function glassMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: cells(), metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 });
  m.userData.legend = { value: 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.legend = m.userData.legend;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float legend;')
      .replace('#include <map_fragment>', '')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 cell = texture2D(map, vMapUv).rgb;
        float bright = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
        diffuseColor.rgb = mix(diffuseColor.rgb * cell.g, vec3(0.62, 0.65, 0.68), cell.r * mix(0.55, 0.5, smoothstep(0.0, 0.1, bright)));`,
      )
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, 0.72 * legend);\n#include <opaque_fragment>');
  };
  return m;
}
/** With `legend` the colours stay as in the legend, whatever the light. One shader for both, so switching costs nothing. */
function finish(m: THREE.MeshStandardMaterial, legend: boolean) {
  m.userData.legend.value = legend ? 1 : 0;
  m.roughness = legend ? 0.5 : 0.16;
  m.envMapIntensity = legend ? 0.4 : 1.1;
}

interface Props {
  faces: Map<string, Face>;
  modules: Module[];
  size: Size;
  colors: (m: Module) => string;
  onPointerDown?: (m: Module, e: ThreeEvent<PointerEvent>) => void;
  solid?: boolean;
  legend?: boolean;
}

/** All modules of a design in five draw calls: frame, glass, rails and the back plates of tilted rows. */
export const Modules = memo(function Modules({ faces, modules, size, colors, onPointerDown, solid, legend = false }: Props) {
  const frame = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  const rail = useRef<THREE.InstancedMesh>(null);
  const back = useRef<THREE.InstancedMesh>(null);
  const shown = useMemo(() => modules.filter((m) => faces.has(m.face)), [modules, faces]);
  const material = useMemo(() => glassMaterial(), []);
  useLayoutEffect(() => finish(material, legend), [material, legend]);
  // Buffers grow in steps, so adding a module does not rebuild the mesh every time.
  const room = Math.max(32, 2 ** Math.ceil(Math.log2(shown.length + 1)));
  useLayoutEffect(() => {
    const [a, b, r, k] = [frame.current, glass.current, rail.current, back.current];
    if (!a || !b || !r || !k) return;
    const m4 = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const c = new THREE.Color();
    let plates = 0;
    shown.forEach((m, i) => {
      const face = faces.get(m.face)!;
      const p = pose(face, m, size);
      const [across, slope, normal] = [vec(p.across), vec(p.slope), vec(p.normal)];
      const at = vec(p.centre);
      // The cell pattern is upright, so lying modules are turned with it.
      const [x, y, w, h] = m.portrait ? [across, slope, p.w, p.h] : [slope, across.clone().negate(), p.h, p.w];
      const put = (mesh: THREE.InstancedMesh, index: number, size: [number, number, number], up: number, along = 0) =>
        mesh.setMatrixAt(index, m4.makeBasis(x, y, normal).scale(scale.set(...size)).setPosition(at.clone().addScaledVector(normal, up).addScaledVector(slope, along)));
      put(a, i, [w, h, 0.035], 0);
      put(b, i, [w - 0.05, h - 0.05, 0.01], 0.0165);
      c.set(colors(m));
      // No two real modules look exactly the same.
      if (!legend) c.multiplyScalar(0.8 + 0.5 * (((i * 7919) % 97) / 97));
      b.setColorAt(i, c);
      for (const [j, side] of [-0.27, 0.27].entries()) {
        const bar: [number, number, number] = m.portrait ? [p.w + 0.1, 0.045, 0.045] : [0.045, p.w + 0.1, 0.045];
        put(r, i * 2 + j, bar, -0.04, side * p.h);
      }
      if (m.tilt > 1) {
        const high = 0.08 + p.h * Math.sin((m.tilt * Math.PI) / 180);
        const n = vec(face.n);
        const edge = at.clone().addScaledVector(slope, p.h / 2 + 0.01).addScaledVector(n, -high / 2 - 0.02);
        k.setMatrixAt(plates++, m4.makeBasis(across, n.clone(), across.clone().cross(n)).scale(scale.set(p.w, high, 0.012)).setPosition(edge));
      }
    });
    for (const [mesh, count] of [[a, shown.length], [b, shown.length], [r, shown.length * 2], [k, plates]] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [shown, faces, size, colors, room, material, legend]);
  const common = { receiveShadow: true, frustumCulled: false } as const;
  return (
    <>
      <instancedMesh key={`f${room}`} ref={frame} args={[unit, undefined, room]} castShadow {...common}>
        <meshStandardMaterial color="#8a9297" metalness={0.6} roughness={0.4} />
      </instancedMesh>
      <instancedMesh key={`r${room}`} ref={rail} args={[unit, undefined, room * 2]} raycast={() => null} {...common}>
        <meshStandardMaterial color="#c9cfd2" metalness={0.75} roughness={0.35} />
      </instancedMesh>
      <instancedMesh key={`k${room}`} ref={back} args={[unit, undefined, room]} castShadow raycast={() => null} {...common}>
        <meshStandardMaterial color="#8c9498" metalness={0.6} roughness={0.5} />
      </instancedMesh>
      <instancedMesh
        key={`g${room}${legend}`}
        ref={glass}
        args={[unit, undefined, room]}
        material={material}
        {...common}
        onClick={solid ? (e) => e.stopPropagation() : undefined}
        onPointerDown={onPointerDown && ((e) => e.instanceId !== undefined && shown[e.instanceId] && onPointerDown(shown[e.instanceId], e))}
      />
    </>
  );
});
