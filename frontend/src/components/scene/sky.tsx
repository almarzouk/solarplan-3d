'use client';

// Sky, sunlight and haze for a given position of the sun. World axes here: x east, y up, z south.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clouds } from './textures';

interface Daylight {
  zenith: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  /** Strength of direct sunlight and of the light from the whole sky. */
  direct: number;
  sky: number;
}
/** Colours by height of the sun in degrees; values in between are blended. */
const STOPS: [number, string, string, string, number, number][] = [
  [-14, '#0e1c33', '#24364f', '#000000', 0, 2.4],
  [-5, '#274368', '#a98582', '#000000', 0, 1.5],
  [0, '#41679a', '#f2ab7c', '#ff7a3a', 0.5, 1.15],
  [6, '#5b8cc4', '#fbd3a2', '#ffb270', 3, 1.25],
  [16, '#5a98d8', '#f0e6d2', '#ffe0b8', 4.1, 1.2],
  [35, '#4a90dc', '#d9e9f3', '#fff0da', 4.2, 1.02],
  [65, '#3f88da', '#d3e6f3', '#fff7ec', 4.3, 1],
];

export function daylight(elevation: number): Daylight {
  const i = Math.min(STOPS.length - 2, Math.max(0, STOPS.findIndex((s) => s[0] > elevation) - 1));
  const last = elevation >= STOPS[STOPS.length - 1][0];
  const [a, b] = last ? [STOPS[STOPS.length - 1], STOPS[STOPS.length - 1]] : [STOPS[i], STOPS[i + 1]];
  const x = last ? 0 : Math.min(1, Math.max(0, (elevation - a[0]) / (b[0] - a[0])));
  const mix = (k: 1 | 2 | 3) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), x);
  return { zenith: mix(1), horizon: mix(2), sun: mix(3), direct: a[4] + (b[4] - a[4]) * x, sky: a[5] + (b[5] - a[5]) * x };
}

/** Colour of the distance: between the sky at the horizon and far-away green. */
export const haze = (light: Daylight) => light.horizon.clone().lerp(new THREE.Color('#a3b99c').multiplyScalar(Math.min(1, 0.2 + light.direct / 4)), 0.6);

function sunDirection(azimuth: number, elevation: number): THREE.Vector3 {
  const [a, e] = [THREE.MathUtils.degToRad(azimuth), THREE.MathUtils.degToRad(elevation)];
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() },
      sun: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3() },
      /** 1 for the visible sky; 0 for the picture used as ambient light, without the sun itself and less blue. */
      disc: { value: 1 },
      noise: { value: clouds() },
    },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 dir;
      uniform vec3 zenith, horizon, ground, sun, sunDir;
      uniform float disc;
      uniform sampler2D noise;
      void main() {
        vec3 d = normalize(dir);
        float up = max(d.y, 0.0);
        vec3 c = mix(horizon, zenith, 1.0 - pow(1.0 - up, 3.4));
        float s = max(dot(d, sunDir), 0.0);
        c += sun * (pow(s, 5.0) * 0.10 + pow(s, 48.0) * 0.30 + disc * (pow(s, 420.0) * 0.9 + smoothstep(0.99955, 0.9997, s) * 9.0));
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.16);
          float n = texture2D(noise, p * 0.085 + 0.13).r * 0.62 + texture2D(noise, p * 0.31).r * 0.38;
          float cover = smoothstep(0.51, 0.68, n) * smoothstep(0.015, 0.14, d.y);
          vec3 lit = mix(horizon, vec3(1.0), 0.45 * smoothstep(0.2, 0.7, dot(horizon, vec3(0.3, 0.6, 0.1)))) + sun * (0.10 + pow(s, 8.0) * 0.25);
          c = mix(c, mix(lit, horizon, smoothstep(0.6, 0.86, n) * 0.55), cover * 0.86);
        }
        c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.25 + 0.75 * disc);
        c = mix(c, ground, smoothstep(0.0, 0.28, -d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Puts the colours of the hour on the sky and into the haze. */
function paint(scene: THREE.Scene, material: THREE.ShaderMaterial, light: Daylight, dir: THREE.Vector3) {
  const u = material.uniforms;
  u.zenith.value.copy(light.zenith);
  u.horizon.value.copy(light.horizon);
  u.sun.value.copy(light.sun);
  u.ground.value.set('#8b8a68').lerp(light.horizon, 0.15).multiplyScalar(0.2 + 0.2 * light.direct);
  u.sunDir.value.copy(dir);
  scene.fog = new THREE.Fog(haze(light));
  scene.environmentIntensity = light.sky;
}

/**
 * three.js filters the reflections with 256 samples per pixel, which rooms with small bright lamps need. A sky without the sun's
 * disc looks the same with 64, and a small graphics card is done in a quarter of the time. The property belongs to three.js itself:
 * should a later version lack it, the result stays right and only takes longer.
 */
class SkyFilter extends THREE.PMREMGenerator {
  private samples: THREE.ShaderMaterial | null = null;
  get _ggxMaterial() {
    return this.samples;
  }
  set _ggxMaterial(m: THREE.ShaderMaterial | null) {
    if (m) m.fragmentShader = m.fragmentShader.replace('GGX_SAMPLES 256u', 'GGX_SAMPLES 64u').replace('+ lodBias', '+ lodBias + 1.0');
    this.samples = m;
  }
}

/** Turns the sky into the light from all sides and the reflections. Returns the clean-up. */
function reflect(scene: THREE.Scene, material: THREE.ShaderMaterial, pmrem: THREE.PMREMGenerator) {
  const probe = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
  probe.add(dome);
  material.uniforms.disc.value = 0;
  const target = pmrem.fromScene(probe);
  material.uniforms.disc.value = 1;
  dome.geometry.dispose();
  scene.environment = target.texture;
  return () => target.dispose();
}

/** Large surfaces are drawn after everything that stands in front of them, so that nothing hidden is calculated. */
export const LAST = { lawn: 1, fields: 2, sky: 3 };

/** Grass, fields and leaves use the cheap Lambert model. It lacks the bit of sky that every matt surface mirrors, most of all at a flat angle, so that is added to the colour. */
export const matt = (shader: { fragmentShader: string }) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
    float low = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 4.0);
    diffuseColor.rgb += vec3(0.012, 0.013, 0.017) + low * vec3(0.01, 0.014, 0.045);`,
  );
};

/** Shortest time between two pictures of the sky, in milliseconds. Filtering one for matt and glossy surfaces is a lot of work for a small graphics card. */
const PAUSE = 200;

export function Sky({ azimuth, elevation, reach, detail }: { azimuth: number; elevation: number; reach: number; detail: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const light = useMemo(() => daylight(elevation), [elevation]);
  const dir = useMemo(() => sunDirection(azimuth, elevation), [azimuth, elevation]);
  const material = useMemo(() => skyMaterial(), []);
  const pmrem = useMemo(() => new SkyFilter(gl), [gl]);
  const lamp = useRef<THREE.DirectionalLight>(null);
  const mirror = useRef<{ at: number; clear: () => void } | null>(null);
  // Reflections change slowly, so they are redrawn in steps while the sun moves.
  const step = `${Math.round(elevation / 2.5)}/${Math.round(azimuth / 9)}`;

  useLayoutEffect(() => {
    paint(scene, material, light, dir);
    invalidate();
  }, [material, light, dir, scene, invalidate]);

  // `step` is listed on purpose: one picture per step of the sun, and the last one always.
  useLayoutEffect(() => {
    const draw = () => {
      const old = mirror.current;
      mirror.current = { at: performance.now(), clear: reflect(scene, material, pmrem) };
      old?.clear();
      invalidate();
    };
    const wait = mirror.current ? mirror.current.at + PAUSE - performance.now() : 0;
    if (wait <= 0) return draw();
    const id = setTimeout(draw, wait);
    return () => clearTimeout(id);
  }, [step, material, pmrem, scene, invalidate]);

  useLayoutEffect(() => {
    const c = lamp.current?.shadow.camera;
    if (!c) return;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 0.5;
    c.far = reach * 5;
    c.updateProjectionMatrix();
  }, [reach]);

  // The haze begins behind the building, also where a large hall keeps the camera far away.
  useFrame(({ camera, scene }) => {
    const fog = scene.fog as THREE.Fog;
    fog.near = Math.max(70, camera.position.length() * 1.2);
    fog.far = fog.near + 570;
  });

  useEffect(
    () => () => {
      mirror.current?.clear();
      mirror.current = null;
      material.dispose();
      pmrem.dispose();
    },
    [material, pmrem],
  );

  return (
    <>
      <mesh material={material} renderOrder={LAST.sky} frustumCulled={false}>
        <sphereGeometry args={[800, 48, 24]} />
      </mesh>
      <directionalLight
        ref={lamp}
        castShadow
        position={dir.clone().setY(Math.max(dir.y, 0.03)).multiplyScalar(reach * 2.5)}
        intensity={light.direct}
        color={light.sun}
        shadow-mapSize={[detail, detail]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={1.4}
      />
    </>
  );
}
