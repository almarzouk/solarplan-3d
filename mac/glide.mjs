// How smooth the landing page is on this computer: the four glides forward and back, and one long scroll.
// Usage: REPO=<folder with node_modules/@playwright/test> BROWSER=<path of Brave> node glide.mjs [url]
import { createRequire } from 'module';
import os from 'os';
const { chromium } = createRequire((process.env.REPO ?? '/home/user/work/solarplan-3d/frontend') + '/')('@playwright/test');
const url = process.argv[2] ?? 'http://localhost:3880/';
const soft = !!process.env.SOFT;
const b = await chromium.launch(soft ? { executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] } : { ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : { channel: 'chrome' }), headless: false });
const sum = (a) => a.reduce((s, x) => s + x, 0);
const tell = (d) => `${String(d.length).padStart(4)} pictures, ${(1000 / (sum(d) / d.length)).toFixed(1)} per second, half of them within ${[...d].sort((x, y) => x - y)[d.length >> 1].toFixed(0)} ms, over 34 ms: ${d.filter((x) => x > 34).length}, over 50 ms: ${d.filter((x) => x > 50).length}, longest ${Math.max(...d).toFixed(0)} ms`;
for (const [w, h, factor] of [[1440, 900, 2], [1920, 1080, 1]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: factor, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await c.newPage();
  await p.goto(url); await p.locator('canvas').waitFor(); await p.waitForTimeout(soft ? 20000 : 9000);
  const r = await p.evaluate(async (soft) => {
    const v = document.querySelector('canvas'); const g = v.getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info');
    const out = { gpu: g && e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '', rest: v.width, moving: v.width, glides: [], scroll: [] };
    const frame = () => new Promise((f) => requestAnimationFrame(f));
    const center = (i) => { if (!i) return 0; const q = document.querySelector(`[data-stage="${i}"]`).getBoundingClientRect(); return scrollY + q.top + q.height / 2 - innerHeight / 2; };
    for (const i of [1, 2, 3, 4, 3, 2, 1, 0]) {
      scrollTo({ top: center(i), behavior: 'instant' }); await frame(); await frame();
      const d = []; let t0 = performance.now(); const end = t0 + (soft ? 9000 : 1300);
      while (t0 < end) { await frame(); const t = performance.now(); d.push(t - t0); t0 = t; out.moving = Math.min(out.moving, v.width); }
      out.glides.push(d); await new Promise((f) => setTimeout(f, soft ? 3000 : 900));
    }
    out.after = v.width;
    const last = center(4); let y = 0, t0 = performance.now(); scrollTo(0, 0); await new Promise((f) => setTimeout(f, 2500)); t0 = performance.now();
    while (y < last) { await frame(); const t = performance.now(); out.scroll.push(t - t0); y += Math.min(t - t0, 50) * 1.4; t0 = t; scrollTo(0, y); }
    return out;
  }, soft);
  console.log(`== ${w}x${h} at ${factor}: ${r.gpu}, canvas ${r.rest} wide at rest, ${r.moving} in motion, ${r.after} afterwards, load of the computer ${os.loadavg()[0].toFixed(1)}`);
  console.log('  glides ', tell(r.glides.flat()));
  console.log('  each   ', r.glides.map((d) => `${(1000 / (sum(d) / d.length)).toFixed(0)}/s`).join('  '));
  console.log('  scroll ', tell(r.scroll));
  await c.close();
}
await b.close();
