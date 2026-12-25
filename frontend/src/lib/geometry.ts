// Small helpers for drawing and dragging. The API decides what is valid; this only gives instant feedback.
import type { BuildingGeometry, Design, Face, Module, RoofObstacle, Use, Vec2, Vec3 } from './types';

const rad = Math.PI / 180;

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function toXyz(f: Face, x: number, y: number, up = 0): Vec3 {
  return add(add(add(f.origin, f.u, x), f.v, y), f.n, up);
}
export function toUv(f: Face, p: Vec3): Vec2 {
  const d = add(p, f.origin, -1);
  return [dot(d, f.u), dot(d, f.v)];
}
/** Point of the face below or above a plan position. */
export function planToUv(f: Face, x: number, y: number): Vec2 {
  const det = f.u[0] * f.v[1] - f.v[0] * f.u[1];
  const dx = x - f.origin[0];
  const dy = y - f.origin[1];
  return [(dx * f.v[1] - f.v[0] * dy) / det, (f.u[0] * dy - dx * f.u[1]) / det];
}

export interface Size {
  width: number;
  height: number;
}

export function moduleSize(m: Pick<Module, 'portrait'>, t: Size): Vec2 {
  return m.portrait ? [t.width, t.height] : [t.height, t.width];
}

/** Outline on the roof, in face coordinates. */
export function footprint(m: Module, t: Size): Vec2[] {
  const [w, full] = moduleSize(m, t);
  const h = full * Math.cos(m.tilt * rad);
  const c = Math.cos(m.rot * rad);
  const s = Math.sin(m.rot * rad);
  return (
    [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ] as Vec2[]
  ).map(([a, b]) => [m.x + a * c - b * s, m.y + a * s + b * c]);
}

export interface Pose {
  centre: Vec3;
  across: Vec3;
  slope: Vec3;
  normal: Vec3;
  w: number;
  h: number;
}
export function pose(f: Face, m: Module, t: Size): Pose {
  const [w, h] = moduleSize(m, t);
  const c = Math.cos(m.rot * rad);
  const s = Math.sin(m.rot * rad);
  const tc = Math.cos(m.tilt * rad);
  const ts = Math.sin(m.tilt * rad);
  const across = add([f.u[0] * c, f.u[1] * c, f.u[2] * c], f.v, s);
  const up = add([-f.u[0] * s, -f.u[1] * s, -f.u[2] * s], f.v, c);
  const slope = add([up[0] * tc, up[1] * tc, up[2] * tc], f.n, ts);
  return { centre: toXyz(f, m.x, m.y, 0.1 + (h / 2) * ts), across, slope, normal: cross(across, slope), w, h };
}

export function inside(p: Vec2, ring: Vec2[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function separated(a: Vec2[], b: Vec2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const q = poly[(i + 1) % poly.length];
      const n: Vec2 = [q[1] - poly[i][1], poly[i][0] - q[0]];
      const pa = a.map((p) => p[0] * n[0] + p[1] * n[1]);
      const pb = b.map((p) => p[0] * n[0] + p[1] * n[1]);
      const eps = 0.003 * Math.hypot(...n);
      if (Math.max(...pa) <= Math.min(...pb) + eps || Math.max(...pb) <= Math.min(...pa) + eps) return true;
    }
  }
  return false;
}
export const overlaps = (a: Vec2[], b: Vec2[]) => !separated(a, b);

export function rectRing(o: Pick<RoofObstacle, 'x' | 'y' | 'w' | 'h'>, grow = 0): Vec2[] {
  const a = o.w / 2 + grow;
  const b = o.h / 2 + grow;
  return [
    [o.x - a, o.y - b],
    [o.x + a, o.y - b],
    [o.x + a, o.y + b],
    [o.x - a, o.y + b],
  ];
}

/** Quick answer while dragging: does this module sit on allowed roof, clear of obstacles and other modules? */
export function fits(f: Face, m: Module, others: Module[], obstacles: RoofObstacle[], t: Size, clearance: number): boolean {
  const ring = footprint(m, t);
  const shrunk = ring.map(([x, y]): Vec2 => [m.x + (x - m.x) * 0.998, m.y + (y - m.y) * 0.998]);
  const areas = f.usable ?? [f.outline];
  if (!areas.some((a) => shrunk.every((p) => inside(p, a)))) return false;
  if (obstacles.some((o) => o.face === f.id && overlaps(ring, rectRing(o, clearance)))) return false;
  return !others.some((o) => o.id !== m.id && o.face === f.id && Math.hypot(o.x - m.x, o.y - m.y) < 3 && overlaps(ring, footprint(o, t)));
}

/** Snap to the grid of the nearest module in the same face, so dragged modules line up. */
export function snap(m: Module, others: Module[], t: Size): Module {
  const [w, h] = moduleSize(m, t);
  const near = others.filter((o) => o.id !== m.id && o.face === m.face && o.portrait === m.portrait && o.tilt === m.tilt && Math.abs(o.rot - m.rot) < 0.01);
  if (!near.length || m.rot % 90 !== 0) return m;
  const o = near.reduce((a, b) => (Math.hypot(a.x - m.x, a.y - m.y) < Math.hypot(b.x - m.x, b.y - m.y) ? a : b));
  const [sx, sy] = [w + 0.02, h * Math.cos(m.tilt * rad) + 0.02];
  const gx = o.x + Math.round((m.x - o.x) / sx) * sx;
  const gy = o.y + Math.round((m.y - o.y) / sy) * sy;
  return { ...m, x: Math.abs(gx - m.x) < 0.18 ? gx : m.x, y: Math.abs(gy - m.y) < 0.18 ? gy : m.y };
}

export function rectangle(length: number, width: number, azimuth: number): Vec2[] {
  const a = (180 - azimuth) * rad;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (
    [
      [-length / 2, -width / 2],
      [length / 2, -width / 2],
      [length / 2, width / 2],
      [-length / 2, width / 2],
    ] as Vec2[]
  ).map(([x, y]) => [round2(x * c - y * s), round2(x * s + y * c)]);
}
export const round2 = (v: number) => Math.round(v * 100) / 100;

export const ringArea = (p: Vec2[]) => Math.abs(p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0)) / 2;

/** A low building for work of more than 200 m² is a hall. Where the survey does not say what a building is for, only a wide one counts. */
export const isHall = (area: number, height: number, use?: Use | null) => height < 15 && (use ? use === 'work' && area > 200 : area > 400);

/** How a building is drawn: a home, a hall, or a plain house as the survey shows it. */
export type Style = 'home' | 'business' | 'official';
export const styleOf = (d: Design, b: BuildingGeometry): Style =>
  d.building.source === 'official' && !(d.segment === 'business' && isHall(ringArea(b.footprint), b.height, b.use)) ? 'official' : d.segment;

/** Roofs of halls below this pitch, in degrees, are sheet metal, and so is a steep strip along such a roof. Below 9° nobody lays tiles. */
export const GENTLE = 22;
export const mostlyGentle = (roofs: { pitch: number; area: number }[]) => {
  const area = (all: typeof roofs) => all.reduce((sum, r) => sum + r.area, 0);
  return area(roofs.filter((r) => r.pitch < GENTLE)) > area(roofs) * 0.7;
};
export type Cover = 'flat' | 'metal' | 'tiles';
export const coverOf = (f: Face, faces: Face[], style: Style): Cover =>
  f.flat ? 'flat' : f.pitch < 9 || (style === 'business' && (f.pitch < GENTLE || mostlyGentle(faces))) ? 'metal' : 'tiles';

/** Roughly how much sun a roof gets in a German year, as a share of a flat one: half of it straight from a sun 38° up in the south, half from the whole sky. */
const sunny = (f: Face) => Math.max(0, f.n[2] - f.n[1] * 1.28) / 2 + (1 + f.n[2]) / 4;
/** The roof that brings the most comes first. For lists only: yields come from the calculation. */
export const bySun = (faces: Face[]) => {
  const worth = (f: Face) => sunny(f) * (f.usable_area ?? f.area);
  return [...faces].sort((a, b) => worth(b) - worth(a));
};

/** Length along the eave and width of a rectangle, or null for other shapes. */
export function rectangleSize(p: Vec2[]): [number, number] | null {
  if (p.length !== 4) return null;
  const e = p.map((q, i): Vec2 => [p[(i + 1) % 4][0] - q[0], p[(i + 1) % 4][1] - q[1]]);
  const l = e.map((v) => Math.hypot(...v));
  if ([0, 1].some((i) => Math.abs(e[i][0] * e[i + 1][0] + e[i][1] * e[i + 1][1]) > 0.02 * l[i] * l[i + 1])) return null;
  return [l[0], l[1]];
}

const COMPASS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
const COMPASS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compass(azimuth: number, locale: string): string {
  return (locale === 'en' ? COMPASS_EN : COMPASS)[Math.round((((azimuth % 360) + 360) % 360) / 45) % 8];
}

/** Sun position for the time slider (NOAA approximation, good to about 0.1 degrees). Time is UTC. */
export function sunPosition(date: Date, lat: number, lon: number): { azimuth: number; elevation: number } {
  const d = date.getTime() / 86400000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  const ha = (gmst + lon) * rad - ra;
  const phi = lat * rad;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { azimuth: ((az / rad) % 360 + 360) % 360, elevation: el / rad };
}
