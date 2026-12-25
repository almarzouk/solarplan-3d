// Surfaces of the 3D scene, drawn in the browser. No image is loaded from anywhere, and all of them tile.
import * as THREE from 'three';

/** Small repeatable random generator, so a house looks the same on every visit. */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable smooth noise between 0 and 1. */
function noise(size: number, cells: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let weight = 1;
  let sum = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells * 2 ** o;
    const next = random(seed + o * 101);
    const grid = Float32Array.from({ length: n * n }, next);
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * n;
      const y0 = Math.floor(gy);
      const fy = (gy - y0) ** 2 * (3 - 2 * (gy - y0));
      const [r0, r1] = [y0 * n, ((y0 + 1) % n) * n];
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * n;
        const x0 = Math.floor(gx);
        const fx = (gx - x0) ** 2 * (3 - 2 * (gx - x0));
        const x1 = (x0 + 1) % n;
        const top = grid[r0 + x0] + (grid[r0 + x1] - grid[r0 + x0]) * fx;
        const low = grid[r1 + x0] + (grid[r1 + x1] - grid[r1 + x0]) * fx;
        out[y * size + x] += (top + (low - top) * fy) * weight;
      }
    }
    sum += weight;
    weight /= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

function texture(data: Uint8Array, w: number, h: number, color: boolean, metres?: [number, number]): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (metres) t.repeat.set(1 / metres[0], 1 / metres[1]);
  t.needsUpdate = true;
  return t;
}

/** Surface normals of a height field; `depth` is the height range in texels. */
function normals(height: Float32Array, w: number, h: number, depth: number, metres?: [number, number]): THREE.DataTexture {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const at = (i: number, k: number) => height[((k + h) % h) * w + ((i + w) % w)];
      const dx = (at(x - 1, y) - at(x + 1, y)) * 0.5 * depth;
      const dy = (at(x, y - 1) - at(x, y + 1)) * 0.5 * depth;
      const l = Math.hypot(dx, dy, 1);
      d.set([(dx / l) * 127.5 + 127.5, (dy / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255], (y * w + x) * 4);
    }
  return texture(d, w, h, false, metres);
}

function shades(size: [number, number], pixel: (x: number, y: number) => [number, number, number], metres: [number, number]): THREE.DataTexture {
  const [w, h] = size;
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      d.set([Math.min(255, r), Math.min(255, g), Math.min(255, b), 255], (y * w + x) * 4);
    }
  return texture(d, w, h, true, metres);
}

export interface Surface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}
const once = <T>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

/** Interlocking pantiles, 30 cm wide and 34 cm per row. The rows start at the eave (v = 0). */
export const tiles = once((): Surface => {
  const [n, size] = [8, 512];
  const px = size / n;
  const metres: [number, number] = [n * 0.3, n * 0.34];
  const next = random(7);
  const tone = Float32Array.from({ length: n * n }, () => 0.86 + next() * 0.2);
  const grain = noise(size, 16, 4, 3);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const fx = (x % px) / px;
      const fy = (y % px) / px;
      const wave = (0.5 - 0.5 * Math.cos(4 * Math.PI * fx)) ** 0.8;
      height[y * size + x] = wave * 0.55 + (1 - fy) * 0.5 + grain[y * size + x] * 0.06 - (fx < 0.03 ? 0.2 : 0);
    }
  const map = shades(
    [size, size],
    (x, y) => {
      const fx = (x % px) / px;
      const fy = (y % px) / px;
      const wave = 0.5 - 0.5 * Math.cos(4 * Math.PI * fx);
      const lap = Math.min(1, (1 - fy) / 0.16); // shade under the tile above
      const v = 236 * tone[Math.floor(y / px) * n + Math.floor(x / px)] * (0.72 + 0.28 * wave) * (0.45 + 0.55 * lap) * (0.86 + 0.28 * grain[y * size + x]) * (fx < 0.03 ? 0.7 : 1);
      return [v, v, v];
    },
    metres,
  );
  return { map, normalMap: normals(height, size, size, 14, metres) };
});

export const plaster = once((): Surface => {
  const [size, metres]: [number, [number, number]] = [256, [1.6, 1.6]];
  const fine = noise(size, 64, 2, 11);
  const wide = noise(size, 4, 3, 12);
  return {
    map: shades([size, size], (x, y) => { const v = 234 + 14 * wide[y * size + x] + 7 * fine[y * size + x]; return [v, v, v]; }, metres),
    normalMap: normals(fine, size, size, 0.55, metres),
  };
});

/** Vertical ribs of the metal cladding on halls. The sheets, one metre wide, differ a little: from far away that is all one sees of a long wall. */
export const cladding = once((): Surface => {
  const [w, h, metres]: [number, number, [number, number]] = [512, 4, [4, 1]];
  const height = new Float32Array(w * h);
  const rib = (x: number) => Math.min(1, Math.max(0, 3 * Math.abs(((x / w) * 20) % 1 - 0.5) - 0.35));
  const sheet = (x: number) => [0.97, 1, 0.94, 0.985][Math.floor((x / w) * 4)] * (((x / w) * 4) % 1 < 0.03 ? 0.8 : 1);
  for (let i = 0; i < height.length; i++) height[i] = rib(i % w);
  return { map: shades([w, h], (x) => { const v = (212 + 40 * rib(x)) * sheet(x); return [v, v, v]; }, metres), normalMap: normals(height, w, h, 5, metres) };
});

export const bricks = once((): Surface => {
  const [size, metres]: [number, [number, number]] = [256, [1, 1]];
  const [rows, cols] = [12, 4];
  const next = random(23);
  const tone = Array.from({ length: rows * cols }, () => 0.78 + next() * 0.3);
  const grain = noise(size, 24, 3, 24);
  const joint = (x: number, y: number) => {
    const fy = ((y / size) * rows) % 1;
    const fx = ((x / size) * cols + (Math.floor((y / size) * rows) % 2) * 0.5) % 1;
    return fy < 0.13 || fx < 0.045;
  };
  const height = new Float32Array(size * size);
  for (let i = 0; i < height.length; i++) height[i] = joint(i % size, Math.floor(i / size)) ? 0 : 0.8 + grain[i] * 0.2;
  return {
    map: shades(
      [size, size],
      (x, y) => {
        if (joint(x, y)) return [196, 190, 180];
        const row = Math.floor((y / size) * rows);
        const v = tone[row * cols + (Math.floor((x / size) * cols + (row % 2) * 0.5) % cols)] * (0.8 + 0.35 * grain[y * size + x]);
        return [150 * v, 92 * v, 72 * v];
      },
      metres,
    ),
    normalMap: normals(height, size, size, 3, metres),
  };
});

export const gravel = once((): Surface => {
  const [size, metres]: [number, [number, number]] = [256, [1.5, 1.5]];
  const n = noise(size, 40, 2, 31);
  return { map: shades([size, size], (x, y) => { const v = 120 + 135 * n[y * size + x]; return [v, v * 0.985, v * 0.95]; }, metres), normalMap: normals(n, size, size, 7, metres) };
});

export const paving = once((): Surface => {
  const [size, metres]: [number, [number, number]] = [256, [2.4, 2.4]];
  const n = noise(size, 20, 4, 41);
  const next = random(42);
  const tone = Array.from({ length: 16 }, () => 0.93 + next() * 0.1);
  const joint = (x: number, y: number) => ((x / size) * 4) % 1 < 0.022 || ((y / size) * 4) % 1 < 0.022;
  const height = new Float32Array(size * size);
  for (let i = 0; i < height.length; i++) height[i] = joint(i % size, Math.floor(i / size)) ? 0 : 0.9 + n[i] * 0.1;
  return {
    map: shades([size, size], (x, y) => { const v = joint(x, y) ? 128 : tone[Math.floor((y / size) * 4) * 4 + Math.floor((x / size) * 4)] * (206 + 40 * n[y * size + x]); return [v, v * 0.99, v * 0.965]; }, metres),
    normalMap: normals(height, size, size, 2.4, metres),
  };
});

/** Flat-roof sheeting with welded seams. */
export const sheeting = once((): Surface => {
  const [size, metres]: [number, [number, number]] = [256, [6, 6]];
  const n = noise(size, 24, 4, 51);
  const seam = (x: number) => ((x / size) * 4) % 1 < 0.02;
  const height = new Float32Array(size * size);
  for (let i = 0; i < height.length; i++) height[i] = (seam(i % size) ? 0.9 : 0.4) + n[i] * 0.2;
  return { map: shades([size, size], (x, y) => { const v = (seam(x) ? 178 : 202) + 44 * n[y * size + x]; return [v, v, v]; }, metres), normalMap: normals(height, size, size, 2, metres) };
});

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = true, color = true): THREE.CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Mown lawn, 11 m per repeat. */
export const lawn = once(() => {
  const t = canvas(1024, 1024, (c) => {
    const next = random(61);
    const n = noise(256, 4, 5, 62);
    c.fillStyle = '#5f7436';
    c.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const v = n[y * 256 + x] - 0.5;
        c.fillStyle = v > 0 ? `rgba(148,150,78,${v * 1.5})` : `rgba(38,62,24,${-v * 1.5})`;
        c.fillRect(x * 4, y * 4, 4, 4);
      }
    for (let i = 0; i < 34000; i++) {
      const [x, y, a] = [next() * 1024, next() * 1024, next() * 6.283];
      const l = 2 + next() * 5;
      c.strokeStyle = `hsla(${70 + next() * 24}, ${28 + next() * 20}%, ${20 + next() * 28}%, .5)`;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    }
    for (let i = 0; i < 60; i++) {
      c.fillStyle = next() > 0.4 ? 'rgba(244,244,232,.8)' : 'rgba(236,200,60,.85)';
      c.fillRect(next() * 1024, next() * 1024, 2, 2);
    }
  });
  t.repeat.set(1 / 11, 1 / 11);
  return t;
});

/** Farmland around the plot in May, 1200 m wide: meadows, young grain and rapeseed in bloom. North is up. */
export const fields = once(() => {
  const size = 2048;
  const m = size / 1200;
  const angle = -0.2;
  return canvas(
    size,
    size,
    (c) => {
      const next = random(71);
      const meadow: [string, string] = ['#66793b', '#5d7035'];
      const rape: [string, string] = ['#c9ab12', '#b2960d'];
      const kinds: [string, string][] = [meadow, ['#7c8f48', '#718441'], ['#8a9a55', '#7f8f4c'], ['#59702f', '#50662a'], ['#97975a', '#8b8b50']];
      c.fillStyle = meadow[0];
      c.fillRect(0, 0, size, size);
      c.translate(size / 2, size / 2);
      c.rotate(angle);
      // y grows to the south here; the first views look north across the rapeseed.
      const field = (x: number, y: number, w: number, h: number, [base, line]: [string, string], along: boolean) => {
        c.fillStyle = base;
        c.fillRect(x * m, y * m, w * m, h * m);
        c.strokeStyle = line;
        c.lineWidth = 0.8 * m;
        c.beginPath();
        for (let k = 3; k < (along ? h : w); k += 3) {
          c.moveTo((along ? x : x + k) * m, (along ? y + k : y) * m);
          c.lineTo((along ? x + w : x + k) * m, (along ? y + k : y + h) * m);
        }
        c.globalAlpha = 0.5;
        c.stroke();
        c.globalAlpha = 1;
      };
      let [y, row] = [-900, 0];
      while (y < 900) {
        const h = 90 + next() * 80;
        let x = -900 - next() * 80;
        while (x < 900) {
          const w = 140 + next() * 170;
          field(x + 1.5, y + 1.5, w - 3, h - 3, next() < 0.24 ? rape : kinds[Math.floor(next() * kinds.length)], (row++ & 1) === 0);
          x += w;
        }
        y += h;
      }
      field(-420, -46, 840, 110, meadow, true);
      field(-420, -128, 680, 80, rape, true);
      field(263, -128, 280, 80, kinds[1], false);
      c.fillStyle = '#a59f88';
      c.fillRect(-900 * m, -47.5 * m, 1800 * m, 3 * m);
      const n = noise(256, 6, 5, 72);
      c.rotate(-angle);
      for (let k = 0; k < 256 * 256; k++) {
        const v = n[k] - 0.5;
        c.fillStyle = v > 0 ? `rgba(240,236,190,${v * 0.5})` : `rgba(24,44,10,${-v * 0.8})`;
        c.fillRect((k % 256) * 8 - size / 2, Math.floor(k / 256) * 8 - size / 2, 8, 8);
      }
    },
    false,
  );
});

/** Solar cells for a portrait module: red marks the fine conductors, green the tone of each half-cell. */
export const cells = once(() =>
  canvas(
    384,
    576,
    (c) => {
      const next = random(81);
      const [cols, rows] = [6, 18];
      const [w, h] = [384 / cols, 576 / rows];
      c.fillStyle = 'rgb(60,190,0)';
      c.fillRect(0, 0, 384, 576);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          c.fillStyle = `rgb(0,${Math.round(232 + next() * 23)},0)`;
          c.fillRect(x * w + 1.2, y * h + 1 + (y === rows / 2 ? 2 : 0), w - 2.4, h - 2 - (y === rows / 2 ? 2 : 0));
          c.fillStyle = 'rgba(92,232,0,.8)';
          for (let k = 1; k < 8; k++) c.fillRect(x * w + (k * w) / 8, y * h + 1, 0.9, h - 2);
        }
    },
    false,
    false,
  ),
);

/** A sprig of leaves with transparent gaps; crowns and hedges are made of many of these. */
export const leaves = once(() =>
  canvas(
    256,
    256,
    (c) => {
      const next = random(91);
      for (let i = 0; i < 74; i++) {
        const a = next() * 6.283;
        const r = Math.sqrt(next()) * 96;
        c.save();
        c.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
        c.rotate(a + (next() - 0.5) * 2);
        const l = 15 + next() * 11;
        const v = 176 + next() * 79;
        c.fillStyle = `rgb(${v * 0.96},${v},${v * 0.8})`;
        c.beginPath();
        c.ellipse(0, 0, l, l * 0.46, 0, 0, 6.284);
        c.fill();
        c.strokeStyle = `rgba(${v * 0.6},${v * 0.72},${v * 0.42},.8)`;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-l, 0);
        c.lineTo(l, 0);
        c.stroke();
        c.restore();
      }
    },
    false,
  ),
);

/** What shows behind a window pane: a dim room with light curtains. The second picture is the lit room at night. */
export const room = once(() => {
  const draw = (lit: boolean) =>
    canvas(
      64,
      64,
      (c) => {
        const g = c.createLinearGradient(0, 0, 0, 64);
        g.addColorStop(0, lit ? '#ffdf9e' : '#5b6a70');
        g.addColorStop(1, lit ? '#b8792c' : '#2c363a');
        c.fillStyle = g;
        c.fillRect(0, 0, 64, 64);
        c.fillStyle = lit ? 'rgba(255,240,205,.8)' : 'rgba(222,224,218,.62)';
        for (const [x, w] of [[0, 11], [53, 11]]) for (let k = 0; k < w; k += 3) c.fillRect(x + k, 0, 2, 64);
      },
      false,
    );
  return { day: draw(false), night: draw(true) };
});

export const clouds = once(() => {
  const size = 256;
  const n = noise(size, 5, 6, 97);
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < n.length; i++) d.set([n[i] * 255, n[i] * 255, n[i] * 255, 255], i * 4);
  return texture(d, size, size, false);
});

/** Diagonal stripes for a roof area that must stay free. */
export const stripes = once(() => {
  const t = canvas(64, 64, (c) => {
    c.fillStyle = '#e9ece8';
    c.fillRect(0, 0, 64, 64);
    c.strokeStyle = '#56645d';
    c.lineWidth = 13;
    for (const k of [-64, 0, 64]) {
      c.beginPath();
      c.moveTo(k - 10, 74);
      c.lineTo(k + 74, -10);
      c.stroke();
    }
  });
  t.repeat.set(2, 2);
  return t;
});
