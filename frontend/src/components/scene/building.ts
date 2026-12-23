// Turns the engine's plain roof and wall polygons into a believable building.
// Overhang, gutters, windows and doors are decoration: figures and clicks use the engine's polygons.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isHall, toUv } from '@/lib/geometry';
import type { BuildingGeometry, Face, Vec2, Vec3 } from '@/lib/types';

export type Style = 'home' | 'business' | 'official';
export type Part = 'wall' | 'plinth' | 'frame' | 'glass' | 'lit' | 'door' | 'edge' | 'metal' | 'ridge';
type Parts = Record<Part, THREE.BufferGeometry[]>;

const vec = (p: Vec3) => new THREE.Vector3(...p);
/** Roofs of halls below this pitch, in degrees, are sheet metal. */
export const GENTLE = 22;
const near = (a: Vec3 | Vec2, b: Vec3 | Vec2, eps = 0.02) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps;

function geometry(position: number[], normal: number[], uv: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Flat polygon with holes. `place` maps plane coordinates to space; uv is in metres, so textures keep their real size. */
export function plate(ring: THREE.Vector2[], holes: THREE.Vector2[][], place: (p: THREE.Vector2) => THREE.Vector3, normal: THREE.Vector3): THREE.BufferGeometry {
  const points = [ring, ...holes].flat();
  const index = THREE.ShapeUtils.triangulateShape(ring, holes).flatMap(([a, b, c]) => {
    const [p, q, r] = [points[a], points[b], points[c]];
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0 ? [a, b, c] : [a, c, b];
  });
  return geometry(points.flatMap((p) => place(p).toArray()), points.flatMap(() => normal.toArray()), points.flatMap((p) => [p.x, p.y]), index);
}

function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): THREE.BufferGeometry {
  const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
  const [w, h] = [a.distanceTo(b), a.distanceTo(d)];
  return geometry([a, b, c, d].flatMap((p) => p.toArray()), [n, n, n, n].flatMap((p) => p.toArray()), [0, 0, w, 0, w, h, 0, h], [0, 1, 2, 0, 2, 3]);
}

const box = (w: number, d: number, h: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, d, h).translate(x, y, z);

/** Round bar between two points; `half` keeps the lower half (gutter) or the upper half (ridge tile). */
function bar(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1 = r0, half?: 'gutter' | 'cap'): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, along.length(), half ? 10 : 12, 1, true, half ? Math.PI / 2 : 0, half ? Math.PI : Math.PI * 2);
  const y = along.normalize();
  const x = new THREE.Vector3(0, 0, half === 'cap' ? 1 : -1).cross(y).normalize();
  if (!x.lengthSq()) x.set(1, 0, 0);
  const z = x.clone().cross(y);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(from.clone().lerp(to, 0.5)));
}

// ---- Walls ---------------------------------------------------------------------------------------------------------

interface Opening {
  kind: 'window' | 'terrace' | 'door' | 'gate';
  s: number;
  z: number;
  w: number;
  h: number;
}
interface Wall {
  /** Local axes: x to the right seen from outside, y into the building, z up. */
  at: THREE.Matrix4;
  out: THREE.Vector3;
  ring: THREE.Vector2[];
  length: number;
  /** Height at which the roof starts, and whether the wall stands on the ground. */
  low: number;
  ground: boolean;
  shared: boolean;
}

/** The engine cuts a gable wall at the ridge. Joined again, windows can sit anywhere in it. */
function joinWalls(walls: Vec3[][]): Vec3[][] {
  const plain = (w: Vec3[]) => w.length === 4 && w[1][2] === 0 && w[2][2] === 0 && near(w[0], w[1]) && near(w[2], w[3]);
  const out = walls.filter((w) => !plain(w)).map((w) => [...w]);
  const tops = walls.filter(plain).map((w) => [w[0], w[3]]);
  const turn = (a: Vec3[], b: Vec3[]) => {
    const [p, q] = [a[a.length - 1], b[b.length - 1]];
    return Math.abs((p[0] - a[0][0]) * (q[1] - b[0][1]) - (p[1] - a[0][1]) * (q[0] - b[0][0]));
  };
  for (let i = 0; i < tops.length; i++)
    for (let j = 0; j < tops.length; j++)
      if (i !== j && near(tops[i][tops[i].length - 1], tops[j][0]) && turn(tops[i], tops[j]) < 0.01) {
        tops[i] = [...tops[i], ...tops[j].slice(1)];
        tops.splice(j, 1);
        i = -1;
        break;
      }
  for (const t of tops) {
    const [a, b] = [t[0], t[t.length - 1]];
    out.push([[a[0], a[1], 0], [b[0], b[1], 0], ...[...t].reverse()]);
  }
  return out;
}

function toWall(poly: Vec3[], b: BuildingGeometry, party: number[], touching: Vec3[][]): Wall | null {
  const p = poly.map(vec);
  const out = new THREE.Vector3();
  p.forEach((a, i) => out.add(a.clone().sub(p[0]).cross(p[(i + 1) % p.length].clone().sub(p[0]))));
  out.setZ(0);
  if (out.length() < 0.05) return null;
  out.normalize();
  const right = new THREE.Vector3(0, 0, 1).cross(out);
  const start = Math.min(...p.map((q) => q.dot(right)));
  const ring = p.map((q) => new THREE.Vector2(q.dot(right) - start, q.z));
  const length = Math.max(...ring.map((q) => q.x));
  const base = right.clone().multiplyScalar(start).addScaledVector(out, p[0].dot(out));
  const bottom = Math.min(...ring.map((q) => q.y));
  const mid: Vec2 = [base.x + (right.x * length) / 2, base.y + (right.y * length) / 2];
  const shared =
    party.some((i) => {
      const [a, c] = [b.footprint[i], b.footprint[(i + 1) % b.footprint.length]];
      return a && c && distance(mid, a, c) < 0.05;
    }) || touching.some((w) => w.some((a, i) => distance(mid, [a[0], a[1]], [w[(i + 1) % w.length][0], w[(i + 1) % w.length][1]]) < 0.4));
  return {
    at: new THREE.Matrix4().makeBasis(right, out.clone().negate(), new THREE.Vector3(0, 0, 1)).setPosition(base),
    out,
    ring,
    length,
    low: Math.min(...ring.filter((q) => q.y > bottom + 0.4 && (q.x < 0.02 || q.x > length - 0.02)).map((q) => q.y), 60),
    ground: bottom < 0.3,
    shared,
  };
}

function distance(p: Vec2, a: Vec2, b: Vec2): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function contains(ring: THREE.Vector2[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    if (ring[i].y > y !== ring[j].y > y && x < ((ring[j].x - ring[i].x) * (y - ring[i].y)) / (ring[j].y - ring[i].y) + ring[i].x) hit = !hit;
  return hit;
}
const fitsIn = (w: Wall, o: Opening, side = 0.3, top = 0.42) =>
  [-1, 0, 1].every((k) => contains(w.ring, o.s + k * (o.w / 2 + side), o.z + o.h + top) && contains(w.ring, o.s + k * (o.w / 2 + side), Math.max(0.01, o.z)));

function wallsOf(b: BuildingGeometry, party: number[]): Wall[] {
  const touching = b.neighbours.flatMap((n) => n.walls);
  return joinWalls(b.walls).flatMap((w) => toWall(w, b, party, touching) ?? []);
}

/** Windows and doors in a calm grid. The entrance faces east and the terrace south, where the first view shows them. */
function openings(walls: Wall[], style: Style): Map<Wall, Opening[]> {
  const plan = new Map<Wall, Opening[]>();
  const free = walls.filter((w) => w.ground && !w.shared && w.length > 2.4 && w.low > 2.3 && w.low < 60);
  const best = (from: Wall[], x: number, y: number) => [...from].sort((a, b) => b.out.x * x + b.out.y * y - (a.out.x * x + a.out.y * y) || b.length - a.length)[0];
  const eave = Math.min(...free.map((w) => w.low));
  if (style === 'business' && eave >= 3.6) {
    const front = best(free.filter((w) => w.length > 9), 0.35, -1);
    for (const w of free) {
      const list: Opening[] = [];
      const n = Math.max(1, Math.round(w.length / 5));
      const gate = Math.min(4, eave - 1.7);
      for (let k = 0; k < n; k++) {
        const s = (w.length * (k + 0.5)) / n;
        if (w === front && k === 0) list.push({ kind: 'door', s, z: 0, w: 1.9, h: 2.3 }, { kind: 'window', s, z: 2.75, w: 3.4, h: Math.max(0.6, Math.min(1, eave - 3.5)) });
        else if (w === front && k % 2 === 1 && n > 2) list.push({ kind: 'gate', s, z: 0, w: 3.5, h: gate });
        else if (eave > 4.4) list.push({ kind: 'window', s, z: eave - 1.95, w: 3.4, h: 1 });
      }
      plan.set(w, list.filter((o) => fitsIn(w, o, 0.15, 0.25)));
    }
    return plan;
  }
  const entrance = best(free, 1, 0);
  const terrace = best(free.filter((w) => w !== entrance && w.length > 5), 0, -1);
  const floors = Math.max(1, Math.floor((eave + 0.55) / 2.65));
  const storey = floors === 1 ? Math.min(2.75, eave) : eave / floors;
  const height = Math.min(1.35, storey - 1.15);
  for (const w of free) {
    const list: Opening[] = [];
    const n = Math.max(1, Math.floor((w.length - 0.6) / 2.75));
    const levels = Math.max(1, Math.floor((w.low + 0.1) / storey));
    for (let f = 0; f < levels; f++)
      for (let k = 0; k < n; k++) {
        const s = (w.length * (k + 0.5)) / n;
        const middle = k === Math.floor((n - 1) / 2);
        if (f === 0 && w === entrance && middle) list.push({ kind: 'door', s, z: 0, w: 1.1, h: 2.15 });
        else if (f === 0 && w === terrace && Math.abs(k - (n - 1) / 2) < 1 && style === 'home') list.push({ kind: 'terrace', s, z: 0.02, w: Math.min(2.3, w.length / n - 0.7), h: 2.2 });
        else list.push({ kind: 'window', s, z: f * storey + 0.92, w: Math.min(1.25, w.length - 1.1), h: height });
      }
    // Attic windows in the gable, if the triangle leaves room for them.
    const attic = levels * storey + 0.7;
    const pair = [-1, 1].map((k): Opening => ({ kind: 'window', s: w.length / 2 + k * 0.95, z: attic, w: 0.9, h: 1.2 }));
    if (Math.max(...w.ring.map((q) => q.y)) > w.low + 1.5) list.push(...pair);
    plan.set(w, list.filter((o) => fitsIn(w, o, 0.25, o.z > w.low ? 0.5 : 0.12)));
  }
  return plan;
}

function addWall(parts: Parts, w: Wall, list: Opening[], style: Style, index: number) {
  const put = (part: Part, ...g: THREE.BufferGeometry[]) => parts[part].push(...g.map((x) => x.applyMatrix4(w.at)));
  const depth = style === 'business' ? 0.09 : 0.14;
  const hole = (o: Opening) => [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector2(o.s + (x * o.w) / 2, o.z + y * o.h));
  const top = Math.max(...w.ring.map((q) => q.y));
  // The wall ends just below the roof surface, so its edge never shines through.
  const ring = w.ring.map((q) => new THREE.Vector2(q.x, q.y > w.low - 0.05 && top > 1 ? q.y - 0.04 : q.y));
  put('wall', plate(ring, list.map(hole), (p) => new THREE.Vector3(p.x, 0, p.y), new THREE.Vector3(0, -1, 0)));
  for (const [i, o] of list.entries()) {
    const c = hole(o);
    c.forEach((p, k) => {
      const q = c[(k + 1) % 4];
      put('wall', quad(new THREE.Vector3(q.x, 0, q.y), new THREE.Vector3(p.x, 0, p.y), new THREE.Vector3(p.x, depth, p.y), new THREE.Vector3(q.x, depth, q.y)));
    });
    const [l, r, b, t] = [o.s - o.w / 2, o.s + o.w / 2, o.z, o.z + o.h];
    const f = 0.07;
    const pane = (x0: number, x1: number, z0: number, z1: number, part: Part) => put(part, quad(new THREE.Vector3(x0, depth - 0.02, z0), new THREE.Vector3(x1, depth - 0.02, z0), new THREE.Vector3(x1, depth - 0.02, z1), new THREE.Vector3(x0, depth - 0.02, z1)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)));
    if (o.kind === 'gate') {
      put('edge', box(o.w, 0.05, o.h, o.s, depth, o.z + o.h / 2));
      for (let z = 0.5; z < o.h - 0.1; z += 0.5) put('metal', box(o.w, 0.012, 0.02, o.s, depth - 0.028, z));
      put('metal', box(o.w + 0.3, 0.05, 0.12, o.s, -0.02, t + 0.06), box(0.12, 0.05, o.h, l - 0.06, -0.02, o.h / 2), box(0.12, 0.05, o.h, r + 0.06, -0.02, o.h / 2));
      continue;
    }
    const bars = [box(o.w, 0.06, f, o.s, depth - 0.02, b + f / 2), box(o.w, 0.06, f, o.s, depth - 0.02, t - f / 2), box(f, 0.06, o.h, l + f / 2, depth - 0.02, b + o.h / 2), box(f, 0.06, o.h, r - f / 2, depth - 0.02, b + o.h / 2)];
    const splits = o.kind === 'door' ? (o.w > 1.5 ? 2 : 1) : Math.max(1, Math.round(o.w / 0.85));
    for (let k = 1; k < splits; k++) bars.push(box(f * 1.2, 0.06, o.h, l + (o.w * k) / splits, depth - 0.02, b + o.h / 2));
    put('frame', ...bars);
    if (o.kind === 'door' && o.w < 1.5) {
      put('door', box(o.w - 0.1, 0.05, o.h - 0.1, o.s, depth - 0.01, o.h / 2));
      pane(o.s + 0.16, o.s + 0.32, 0.35, o.h - 0.3, 'lit');
      parts.lit[parts.lit.length - 1].applyMatrix4(new THREE.Matrix4().makeTranslation(w.out.clone().multiplyScalar(0.03)));
      put('metal', box(0.025, 0.05, 0.9, o.s - 0.36, depth - 0.07, 1.15));
    } else pane(l + f * 0.5, r - f * 0.5, b + f * 0.5, t - f * 0.5, (index * 3 + i * 5) % 4 === 0 ? 'glass' : 'lit');
    if (o.kind === 'window') put('metal', box(o.w + 0.1, 0.2, 0.03, o.s, 0.04, b - 0.01));
    if (o.kind === 'door') {
      put('metal', box(o.w + 1.1, 1.15, 0.07, o.s, -0.55, t + 0.2));
      put('plinth', box(o.w + 0.7, 1.1, 0.12, o.s, -0.54, 0.03));
    }
  }
  // Plinth along the ground, open at doors.
  const doors = list.filter((o) => o.z < 0.1).sort((a, b) => a.s - b.s);
  if (!w.ground || w.low > 59) return;
  let from = 0;
  for (const o of [...doors, null]) {
    const to = o ? o.s - o.w / 2 : w.length;
    if (to - from > 0.05) put('plinth', box(to - from, 0.03, 0.34, (from + to) / 2, -0.012, 0.17));
    if (o) from = o.s + o.w / 2;
  }
}

// ---- Roof ----------------------------------------------------------------------------------------------------------

interface Edge {
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Direction out of the face, in its plane. */
  out: THREE.Vector3;
  kind: 'eave' | 'side' | 'inner';
  grow: number;
}

function edgesOf(face: Face, b: BuildingGeometry, party: number[], style: Style): Edge[] {
  const p = face.polygon.map(vec);
  const n = vec(face.n);
  const pitch = THREE.MathUtils.degToRad(face.pitch);
  return p.map((a, i) => {
    const c = p[(i + 1) % p.length];
    const out = c.clone().sub(a).cross(n).normalize();
    const mid = a.clone().lerp(c, 0.5);
    const k = b.footprint.findIndex((q, j) => [a, mid, c].every((x) => distance([x.x, x.y], q, b.footprint[(j + 1) % b.footprint.length]) < 0.03));
    const level = Math.abs(a.z - c.z) < 0.03;
    const kind = k < 0 ? 'inner' : level && out.z < -0.01 ? 'eave' : 'side';
    let grow = 0;
    if (kind !== 'inner' && !party.includes(k)) {
      if (style === 'official') grow = 0.07;
      else if (style === 'business') grow = 0.16;
      else grow = kind === 'eave' ? Math.min(0.46, 0.28 / Math.sin(pitch)) : 0.26;
    }
    return { a, b: c, out, kind, grow };
  });
}

/** Roof outline with overhang: every edge moves out on its own, corners are where the moved edges meet. */
function overhang(face: Face, edges: Edge[]): THREE.Vector3[] {
  const [u, v, n] = [vec(face.u), vec(face.v), vec(face.n)];
  const o = edges[0].a;
  const flat = (p: THREE.Vector3) => new THREE.Vector2(p.clone().sub(o).dot(u), p.clone().sub(o).dot(v));
  return edges.map((e, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length];
    const [p, d] = [flat(prev.a.clone().addScaledVector(prev.out, prev.grow)), flat(prev.b).sub(flat(prev.a))];
    const [q, f] = [flat(e.a.clone().addScaledVector(e.out, e.grow)), flat(e.b).sub(flat(e.a))];
    const det = d.x * f.y - d.y * f.x;
    const corner = flat(e.a);
    let at = q.clone();
    if (Math.abs(det) > 1e-4 * d.length() * f.length()) at = p.addScaledVector(d, ((q.x - p.x) * f.y - (q.y - p.y) * f.x) / det);
    const far = Math.max(prev.grow, e.grow) * 2.2;
    if (at.distanceTo(corner) > far) at = corner.clone().add(at.sub(corner).setLength(far));
    return o.clone().addScaledVector(u, at.x).addScaledVector(v, at.y).addScaledVector(n, 0);
  });
}

function addRoof(parts: Parts, face: Face, all: { face: Face; edges: Edge[] }[], edges: Edge[], style: Style): THREE.BufferGeometry {
  const n = vec(face.n);
  const ring = overhang(face, edges);
  const flat = ring.map((p) => new THREE.Vector2(...toUv(face, p.toArray() as Vec3)));
  const [u, v, o] = [vec(face.u), vec(face.v), vec(face.origin)];
  const surface = plate(flat, [], (p) => o.clone().addScaledVector(u, p.x).addScaledVector(v, p.y), n);
  if (face.flat) {
    // Low metal coping around a flat roof.
    edges.forEach((e) => {
      if (e.kind === 'inner') return;
      const along = e.b.clone().sub(e.a);
      const m = new THREE.Matrix4().makeBasis(along.clone().normalize(), n.clone().cross(along).normalize(), n).setPosition(e.a.clone().lerp(e.b, 0.5));
      parts.metal.push(box(along.length() + 0.08, 0.34, 0.16, 0, 0.13, 0.05).applyMatrix4(m));
    });
    return surface;
  }
  const deep = style === 'official' ? 0.12 : 0.2;
  const under = ring.map((p) => p.clone().addScaledVector(n, -deep));
  parts.edge.push(plate(flat, [], (p) => o.clone().addScaledVector(u, p.x).addScaledVector(v, p.y).addScaledVector(n, -deep), n.clone().negate()));
  const back = parts.edge[parts.edge.length - 1].index!;
  for (let i = 0; i < back.count; i += 3) {
    const x = back.getX(i + 1);
    back.setX(i + 1, back.getX(i + 2));
    back.setX(i + 2, x);
  }
  edges.forEach((e, i) => {
    const j = (i + 1) % ring.length;
    if (e.kind !== 'inner') parts.edge.push(quad(under[i], under[j], ring[j], ring[i]));
    if (e.kind === 'eave' && style !== 'official') {
      const out = e.out.clone().setZ(0).normalize();
      const [from, to] = [ring[i], ring[j]].map((p) => p.clone().addScaledVector(out, 0.04).add(new THREE.Vector3(0, 0, -0.05)));
      parts.metal.push(bar(from, to, 0.075, 0.075, 'gutter'));
      // Downpipes at both ends: from the gutter back to the wall, then to the ground.
      for (const [end, corner, k] of [[from, e.a, 1], [to, e.b, -1]] as const) {
        const side = e.b.clone().sub(e.a).normalize().multiplyScalar(k * 0.22);
        const wall = corner.clone().add(side).addScaledVector(out, 0.07);
        const start = wall.clone().addScaledVector(out, end.clone().sub(wall).dot(out)).setZ(end.z - 0.05);
        const bend = wall.clone().setZ(end.z - 0.42);
        parts.metal.push(bar(start, bend, 0.042), bar(bend, wall.clone().setZ(0.02), 0.042));
      }
    }
    if (e.kind !== 'inner') return;
    // Ridge and hip tiles where two faces meet and both fall away from the edge.
    const other = all.find((x) => x.face !== face && x.edges.some((y) => y.a.distanceTo(e.b) < 0.03 && y.b.distanceTo(e.a) < 0.03));
    if (!other || all.findIndex((x) => x.face === face) > all.indexOf(other)) return;
    const centre = other.face.polygon.reduce((s, p) => s.add(vec(p)), new THREE.Vector3()).divideScalar(other.face.polygon.length);
    if (centre.sub(e.a).dot(n) > -0.05) return;
    let [from, to] = e.a.z <= e.b.z ? [ring[i], ring[j]] : [ring[j], ring[i]];
    if (from.z > to.z) [from, to] = [to, from];
    const count = Math.max(1, Math.round(from.distanceTo(to) / 0.4));
    const lift = new THREE.Vector3(0, 0, -0.035);
    for (let k = 0; k < count; k++) parts.ridge.push(bar(from.clone().lerp(to, k / count).add(lift), from.clone().lerp(to, (k + 1.12) / count).add(lift), 0.135, 0.115, 'cap'));
  });
  return surface;
}

// ---- Building ------------------------------------------------------------------------------------------------------

export interface BuildingMeshes {
  parts: Partial<Record<Part, THREE.BufferGeometry>>;
  roofs: { face: Face; surface: THREE.BufferGeometry }[];
}

export function buildMeshes(b: BuildingGeometry, style: Style, party: number[] = []): BuildingMeshes {
  const parts: Parts = { wall: [], plinth: [], frame: [], glass: [], lit: [], door: [], edge: [], metal: [], ridge: [] };
  const walls = wallsOf(b, party);
  const plan = openings(walls, style);
  walls.forEach((w, i) => addWall(parts, w, plan.get(w) ?? [], style, i));
  const all = b.faces.map((face) => ({ face, edges: edgesOf(face, b, party, style) }));
  const roofs = all.map(({ face, edges }) => ({ face, surface: addRoof(parts, face, all, edges, style) }));
  return { parts: merged(parts), roofs };
}

/** Where the front door and the terrace doors are, for paths and paving in the garden. */
export function doorsOf(b: BuildingGeometry, style: Style, party: number[] = []): { kind: Opening['kind']; at: Vec2; out: Vec2; width: number }[] {
  const walls = wallsOf(b, party);
  return [...openings(walls, style)].flatMap(([w, list]) =>
    list
      .filter((o) => o.kind !== 'window')
      .map((o) => {
        const p = new THREE.Vector3(o.s, 0, 0).applyMatrix4(w.at);
        return { kind: o.kind, at: [p.x, p.y] as Vec2, out: [w.out.x, w.out.y] as Vec2, width: o.w };
      }),
  );
}

function merged<K extends string>(parts: Record<K, THREE.BufferGeometry[]>): Partial<Record<K, THREE.BufferGeometry>> {
  const out: Partial<Record<K, THREE.BufferGeometry>> = {};
  for (const key of Object.keys(parts) as K[])
    if (parts[key].length) {
      out[key] = mergeGeometries(parts[key]);
      parts[key].forEach((g) => g.dispose());
    }
  return out;
}

type Surround = 'tiled' | 'metal' | 'flat' | 'plaster' | 'panels';
const slope = (up: number) => (Math.acos(Math.min(1, Math.abs(up))) * 180) / Math.PI;

/** The surroundings, joined by surface. The survey knows no materials: halls get cladding, and gentle roofs are sheet metal unless people live below them. */
export function neighbourMeshes(b: BuildingGeometry): Partial<Record<Surround, THREE.BufferGeometry>> {
  const parts: Record<Surround, THREE.BufferGeometry[]> = { tiled: [], metal: [], flat: [], plaster: [], panels: [] };
  const plane = (poly: Vec3[]) => {
    const p = poly.map(vec);
    const n = new THREE.Vector3();
    p.forEach((a, i) => n.add(a.clone().sub(p[0]).cross(p[(i + 1) % p.length].clone().sub(p[0]))));
    const area = n.length() / 2;
    n.normalize();
    const u = Math.abs(n.z) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1).cross(n).normalize();
    const v = n.clone().cross(u);
    const mesh = plate(p.map((q) => new THREE.Vector2(q.dot(u), q.dot(v))), [], (q) => u.clone().multiplyScalar(q.x).addScaledVector(v, q.y).addScaledVector(n, p[0].dot(n)), n);
    return { mesh, plan: area * Math.abs(n.z), pitch: slope(n.z) };
  };
  for (const x of b.neighbours) {
    const roofs = x.roofs.map(plane);
    const plan = (all: typeof roofs) => all.reduce((sum, r) => sum + r.plan, 0);
    const heights = [...x.roofs, ...x.walls].flatMap((r) => r.map((p) => p[2]));
    const hall = isHall(plan(roofs), Math.max(...heights) - Math.min(...heights), x.use) && plan(roofs.filter((r) => r.pitch < GENTLE)) > plan(roofs) * 0.7;
    const metal = x.use ? x.use !== 'home' : hall;
    for (const r of roofs) parts[r.pitch < 9 ? 'flat' : metal && r.pitch < GENTLE ? 'metal' : 'tiled'].push(r.mesh);
    parts[hall ? 'panels' : 'plaster'].push(...x.walls.map((w) => plane(w).mesh));
  }
  return merged(parts);
}

/** A box from the designer, seen as a plain building with a flat roof. */
export function boxGeometry(w: number, d: number, height: number): BuildingGeometry {
  const ring: Vec2[] = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  return {
    faces: [
      {
        id: 'box',
        polygon: ring.map(([x, y]): Vec3 => [x, y, height]),
        outline: ring.map(([x, y]): Vec2 => [x + w / 2, y + d / 2]),
        origin: [-w / 2, -d / 2, height],
        u: [1, 0, 0],
        v: [0, 1, 0],
        n: [0, 0, 1],
        pitch: 0,
        azimuth: 180,
        area: w * d,
        flat: true,
      },
    ],
    walls: ring.map((a, i) => {
      const c = ring[(i + 1) % 4];
      return [[a[0], a[1], height], [a[0], a[1], 0], [c[0], c[1], 0], [c[0], c[1], height]] as Vec3[];
    }),
    footprint: ring,
    height,
    neighbours: [],
  };
}
