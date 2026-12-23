// The first movement of the page: how long do the first pictures take, and what is the browser doing? Usage: node first.mjs [url]
import { createRequire } from 'module';
const require = createRequire(process.env.REPO + '/');
const { chromium } = require('@playwright/test');
const url = process.argv[2] ?? 'http://localhost:3000/';
const b = await chromium.launch(process.env.SOFT ? { executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--ignore-gpu-blocklist'] } : { ...(process.env.BROWSER ? { executablePath: process.env.BROWSER } : { channel: 'chrome' }), headless: false });
for (const [name, before] of [['as it is', ''], ['without the 3D view', "document.querySelector('canvas').parentElement.parentElement.remove()"], ['after a tiny movement', 'scrollTo(0, 2); setTimeout(() => scrollTo(0, 0), 400)']]) {
  const out = [];
  for (let run = 0; run < (process.env.SOFT ? 1 : 3); run++) {
    const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: +(process.env.FACTOR ?? 2), locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    const p = await c.newPage(); await p.goto(url); await p.locator('canvas').waitFor(); await p.waitForTimeout(process.env.SOFT ? 20000 : 8000);
    if (before) { await p.evaluate(before); await p.waitForTimeout(3000); }
    out.push(await p.evaluate(async () => {
      const long = []; const o = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push({ at: Math.round(e.startTime), ms: Math.round(e.duration), busy: Math.round(e.blockingDuration), render: Math.round(e.startTime + e.duration - e.renderStart), layout: Math.round(e.startTime + e.duration - e.styleAndLayoutStart), scripts: e.scripts.map((s) => `${s.invokerType} ${s.sourceFunctionName || s.invoker} ${Math.round(s.duration)}`).slice(0, 5) })));
      o.observe({ type: 'long-animation-frame' });
      const d = []; let t0 = performance.now(); const start = t0;
      for (let i = 0; i < 40; i++) { await new Promise((f) => requestAnimationFrame(f)); const t = performance.now(); d.push(Math.round(t - t0)); t0 = t; if (i >= 5) scrollTo(0, (i - 4) * 12); }
      await new Promise((f) => setTimeout(f, 300)); return { deltas: d.join(' '), long: long.map((l) => ({ ...l, at: l.at - Math.round(start) })) };
    }));
    await c.close();
  }
  console.log(name); for (const r of out) { console.log('  ms between pictures, scrolling starts at the 6th:', r.deltas); for (const l of r.long) console.log('   long', JSON.stringify(l)); }
}
await b.close();
