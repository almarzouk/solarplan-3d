// The most expensive single draws of one picture of the landing scene. Usage: node draws.mjs [url]
import { createRequire } from 'module';
const require = createRequire(process.env.REPO + '/');
const { chromium } = require('@playwright/test');
const url = process.argv[2] ?? 'http://localhost:3000/';
const b = await chromium.launch(process.env.SOFT ? { executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] } : { ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : { channel: 'chrome' }), headless: false });
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: +(process.env.FACTOR ?? 1), locale: 'de-DE', timezoneId: 'Europe/Berlin' });
const p = await c.newPage();
await p.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype; const S = (window.__d = { on: false, log: [] });
  const raw = {}; for (const k of ['bindFramebuffer', 'clear', 'clearColor', 'readPixels', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'useProgram', 'shaderSource', 'attachShader']) raw[k] = P[k];
  const px = new Uint8Array(4); let cur = null, helper = null, own = false, prog = null, n = 0; const src = new WeakMap(), name = new WeakMap();
  P.shaderSource = function (s, t) { src.set(s, t); return raw.shaderSource.call(this, s, t); };
  P.attachShader = function (g, s) { const t = src.get(s) ?? ''; const d = [...t.matchAll(/#define (SHADER_TYPE|SHADER_NAME) (\S+)/g)].map((x) => x[2]).join('/'); const f = ['USE_MAP', 'USE_NORMALMAP', 'USE_ROUGHNESSMAP', 'USE_BUMPMAP', 'USE_ALPHATEST', 'DOUBLE_SIDED', 'USE_INSTANCING ', 'USE_COLOR', 'USE_EMISSIVEMAP'].filter((x) => t.includes('#define ' + x)).join(' '); if (t.includes('gl_FragColor') || t.includes('pc_fragColor')) name.set(g, `${d || 'own shader'} ${f}`); return raw.attachShader.call(this, g, s); };
  P.useProgram = function (g) { prog = g; return raw.useProgram.call(this, g); };
  P.bindFramebuffer = function (t, f) { if (!own) cur = f; return raw.bindFramebuffer.call(this, t, f); };
  function wait(gl) { own = true; const sc = gl.isEnabled(gl.SCISSOR_TEST), col = gl.getParameter(gl.COLOR_CLEAR_VALUE), mask = gl.getParameter(gl.COLOR_WRITEMASK);
    if (!helper) { helper = gl.createFramebuffer(); const r = gl.createRenderbuffer(); const old = gl.getParameter(gl.RENDERBUFFER_BINDING); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1); raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, helper); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); gl.bindRenderbuffer(gl.RENDERBUFFER, old); }
    raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, helper); if (sc) gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true); raw.clearColor.call(gl, (n++ % 200) / 255, 0, 0, 1); raw.clear.call(gl, gl.COLOR_BUFFER_BIT); raw.readPixels.call(gl, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.colorMask(...mask); raw.clearColor.call(gl, ...col); if (sc) gl.enable(gl.SCISSOR_TEST); raw.bindFramebuffer.call(gl, gl.FRAMEBUFFER, cur); own = false; }
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) P[k] = function (...a) { if (!S.on || cur) return raw[k].apply(this, a); S.stop ??= (requestAnimationFrame(() => { S.on = false; }), true); wait(this); const t = performance.now(); raw[k].apply(this, a); wait(this); S.log.push([name.get(prog) ?? '?', k.includes('Elements') ? a[1] : a[2], k.includes('Instanced') ? a[a.length - 1] : 1, performance.now() - t]); };
});
await p.goto(url); await p.locator('canvas').waitFor(); await p.waitForTimeout(process.env.SOFT ? 20000 : 7000);
for (const stage of [0, 1, 4]) {
  const log = await p.evaluate(async ([i, soft]) => {
    const el = document.querySelector(`[data-stage="${i}"]`); const r = el.getBoundingClientRect(); scrollTo(0, scrollY + r.top + r.height / 2 - innerHeight / 2);
    await new Promise((f) => setTimeout(f, soft ? 12000 : 3000)); const S = window.__d; const runs = [];
    for (let k = 0; k < (soft ? 1 : 5); k++) { S.log = []; S.stop = undefined; S.on = true; document.dispatchEvent(new Event('visibilitychange')); await new Promise((f) => setTimeout(f, soft ? 4000 : 500)); S.on = false; runs.push(S.log); }
    return runs[0].map((l, j) => [...l.slice(0, 3), runs.map((x) => x[j]?.[3] ?? 0).sort((a, b) => a - b)[runs.length >> 1]]);
  }, [stage, !!process.env.SOFT]);
  const total = log.reduce((s, l) => s + l[3], 0); console.log(`stage ${stage}: ${log.length} draws, ${total.toFixed(1)} ms one after the other`);
  for (const l of [...log].sort((a, b) => b[3] - a[3]).slice(0, 12)) console.log(`  ${l[3].toFixed(1).padStart(6)} ms ${String(Math.round((l[3] / total) * 100)).padStart(3)}%  ${l[1]} corners x ${l[2]}  ${l[0]}`);
}
await b.close();
