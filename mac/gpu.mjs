// What one frame of the landing scene costs on this graphics card, pass by pass.
// Usage: node gpu.mjs [url]   (needs @playwright/test; REPO = folder with node_modules)
import { createRequire } from 'module';
const require = createRequire(process.env.REPO + '/');
const { chromium } = require('@playwright/test');
const url = process.argv[2] ?? 'http://localhost:3000/';
const b = await chromium.launch(process.env.SOFT ? { executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] } : { ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : { channel: 'chrome' }), headless: false });
for (const factor of (process.env.FACTORS ?? '1,2').split(',').map(Number)) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: factor, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await c.newPage();
  await p.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype;
    const S = (window.__s = { on: false, log: [], frame: 0 });
    const raw = {};
    for (const k of ['bindFramebuffer', 'viewport', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clearColor', 'clear', 'readPixels', 'invalidateFramebuffer', 'blitFramebuffer']) raw[k] = P[k];
    const px = new Uint8Array(4);
    let cur = null, first = null, area = 0, draws = 0, t0 = 0, helper = null, own = false, n = 0;
    const ids = new Map([[null, 0]]);
    const id = (f) => (ids.has(f) ? ids.get(f) : (ids.set(f, ids.size), ids.get(f)));
    function wait(gl) { // everything drawn so far is finished when this one pixel can be read
      own = true;
      const scissor = gl.isEnabled(gl.SCISSOR_TEST), color = gl.getParameter(gl.COLOR_CLEAR_VALUE), mask = gl.getParameter(gl.COLOR_WRITEMASK);
      if (!helper) { helper = gl.createFramebuffer(); const r = gl.createRenderbuffer(); const old = gl.getParameter(gl.RENDERBUFFER_BINDING); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1); raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, helper); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); gl.bindRenderbuffer(gl.RENDERBUFFER, old); }
      raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, helper); if (scissor) gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true);
      raw.clearColor.call(gl, (n++ % 200) / 255, 0, 0, 1); raw.clear.call(gl, gl.COLOR_BUFFER_BIT); raw.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.colorMask(...mask); raw.clearColor.call(gl, ...color); if (scissor) gl.enable(gl.SCISSOR_TEST); raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, cur); own = false;
    }
    window.__flush = (gl) => { if (draws && S.on) { wait(gl); S.log.push([S.frame, id(cur), first, draws, performance.now() - t0]); } draws = 0; area = 0; first = null; t0 = performance.now(); };
    P.bindFramebuffer = function (t, f) { if (!own && f !== cur) { window.__gl = this; window.__flush(this); cur = f; } return raw.bindFramebuffer.call(this, t, f); };
    let vp = '';
    P.viewport = function (x, y, w, h) { vp = `${w}x${h}`; if (w * h > area) { area = w * h; first = vp; } return raw.viewport.call(this, x, y, w, h); };
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) P[k] = function (...a) { if (!draws) { first ??= vp; } draws++; window.__gl = this; return raw[k].apply(this, a); };
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (f) => raf((t) => { f(t); });
    (function tick() { raf(() => { S.frame++; tick(); }); })();
  });
  await p.goto(url); await p.locator('canvas').waitFor(); await p.waitForTimeout(process.env.SOFT ? 15000 : 7000);
  const info = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); const v = document.querySelector('canvas'); return { gpu: g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER), cores: navigator.hardwareConcurrency, canvas: `${v.width}x${v.height}` }; });
  // Every stage once: the camera glides and the sun moves for about a second.
  const log = await p.evaluate(async (soft) => {
    const S = window.__s; S.log = []; S.on = true; window.__flush(window.__gl);
    for (const i of [1, 2, 3, 4]) { const el = document.querySelector(`[data-stage="${i}"]`); const r = el.getBoundingClientRect(); scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2); await new Promise((f) => setTimeout(f, soft ? 9000 : 2500)); window.__flush(window.__gl); }
    S.on = false; return S.log;
  }, !!process.env.SOFT);
  const by = {};
  for (const [frame, fb, size, draws, ms] of log) { const k = `${fb ? 'fb' : 'screen'} ${size}`; (by[k] ??= { ms: [], draws: 0, frames: new Set() }); by[k].ms.push(ms); by[k].draws += draws; by[k].frames.add(frame); }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  console.log(`factor ${factor}`, JSON.stringify(info), 'frames drawn', new Set(log.map((l) => l[0])).size);
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1].ms.reduce((s, x) => s + x, 0) - a[1].ms.reduce((s, x) => s + x, 0))) console.log(`  ${k.padEnd(22)} ${String(v.ms.length).padStart(4)} passes in ${String(v.frames.size).padStart(3)} frames, ${Math.round(v.draws / v.ms.length)} draws each, median ${med(v.ms).toFixed(1)} ms, longest ${Math.max(...v.ms).toFixed(1)} ms, total ${Math.round(v.ms.reduce((s, x) => s + x, 0))} ms`);
  await c.close();
}
await b.close();
