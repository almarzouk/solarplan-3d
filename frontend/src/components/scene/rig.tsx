'use client';

// Camera: frames the building in the part of the canvas that no panel covers, and glides from one view to the next.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Canvas borders covered by other content, in pixels; a value below 1 is a share of the canvas. */
export interface Inset {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}
export interface Shot {
  /** Compass direction from the house to the camera, and height of the camera above the ground, in degrees. */
  bearing?: number;
  angle?: number;
  /** 1 fills the free part of the canvas with the building. */
  distance?: number;
  /** Height the camera looks at, as a share of the building height. */
  focus?: number;
}
interface Pose {
  bearing: number;
  angle: number;
  distance: number;
  target: number;
  shiftX: number;
  shiftY: number;
  fov: number;
}

const rad = THREE.MathUtils.degToRad;
const KEYS = ['bearing', 'angle', 'distance', 'target', 'shiftX', 'shiftY', 'fov'] as const;
const GLIDE = 1.1; // seconds

type Canvas = { width: number; height: number };

function lens(camera: THREE.PerspectiveCamera, size: Canvas, p: Pose) {
  camera.fov = p.fov;
  camera.setViewOffset(size.width, size.height, -p.shiftX, -p.shiftY, size.width, size.height);
}

function aim(camera: THREE.PerspectiveCamera, controls: OrbitControls | null, size: Canvas, p: Pose) {
  const [b, a] = [rad(p.bearing), rad(p.angle)];
  camera.position.set(Math.sin(b) * Math.cos(a) * p.distance, p.target + Math.sin(a) * p.distance, -Math.cos(b) * Math.cos(a) * p.distance);
  lens(camera, size, p);
  camera.lookAt(0, p.target, 0);
  controls?.target.set(0, p.target, 0);
  controls?.update();
}

/** Keeps the direction the person has chosen and only follows the size of the building and the canvas. */
function follow(camera: THREE.PerspectiveCamera, controls: OrbitControls, size: Canvas, from: Pose, to: Pose) {
  const away = camera.position.clone().sub(controls.target).multiplyScalar(to.distance / from.distance);
  controls.target.y += to.target - from.target;
  camera.position.copy(controls.target).add(away);
  lens(camera, size, to);
  controls.update();
}

export function Rig({ radius, height, shot, inset, glide }: { radius: number; height: number; shot: Shot; inset?: Inset; glide?: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as OrbitControls | null;
  const invalidate = useThree((s) => s.invalidate);
  const now = useRef<Pose | null>(null);
  const move = useRef<{ from: Pose; to: Pose; t: number } | null>(null);
  /** What the camera was last fitted to, and whether the person has turned it since. */
  const fitted = useRef<{ view: string; pose: Pose } | null>(null);
  const touched = useRef(false);

  const { bearing = 148, angle = 18, distance = 1, focus = 0.42 } = shot;
  const covered = (v = 0, full: number) => (v < 1 ? v * full : v);
  const [left, right] = [covered(inset?.left, size.width), covered(inset?.right, size.width)];
  const [top, bottom] = [covered(inset?.top, size.height), covered(inset?.bottom, size.height)];

  const show = (p: Pose) => {
    now.current = p;
    aim(camera, controls, size, p);
    invalidate();
  };

  useLayoutEffect(() => {
    const [w, h] = [Math.max(120, size.width - left - right), Math.max(120, size.height - top - bottom)];
    const fov = size.width < size.height * 0.8 ? 42 : 30;
    const pixels = size.height / 2 / Math.tan(rad(fov / 2));
    const wide = (pixels * radius * 2.2) / w;
    const tall = (pixels * (height * Math.cos(rad(angle)) + radius * 2 * Math.sin(rad(angle))) * 1.12) / h;
    const to: Pose = { bearing, angle, distance: Math.max(wide, tall) * distance, target: height * focus, shiftX: (left - right) / 2, shiftY: (top - bottom) / 2, fov };
    const view = [bearing, angle, distance, focus].join();
    const last = fitted.current;
    fitted.current = { view, pose: to };
    if (touched.current && controls && last?.view === view) {
      follow(camera, controls, size, last.pose, to);
      invalidate();
      return;
    }
    touched.current = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (glide && now.current && !calm) {
      move.current = { from: now.current, to, t: 0 };
      invalidate();
    } else show(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `show` only reads what is listed here
  }, [bearing, angle, distance, focus, left, right, top, bottom, size.width, size.height, radius, height, glide]);

  // The controls arrive after the first frame and must look at the same point.
  useEffect(() => {
    if (!controls || !now.current) return;
    controls.target.set(0, now.current.target, 0);
    controls.update();
    const stop = () => {
      touched.current = true;
      move.current = null;
    };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controls]);

  useFrame((_, dt) => {
    const m = move.current;
    if (!m) return;
    m.t = Math.min(1, m.t + Math.min(dt, 0.05) / GLIDE);
    const e = m.t < 0.5 ? 4 * m.t ** 3 : 1 - (-2 * m.t + 2) ** 3 / 2;
    show(Object.fromEntries(KEYS.map((k) => [k, m.from[k] + (m.to[k] - m.from[k]) * e])) as unknown as Pose);
    if (m.t >= 1) move.current = null;
  });
  return null;
}
