// Pictures of public halls on the published site, printed into the log as base64: node halls.mjs <site>
import { createRequire } from 'module';
const { chromium } = createRequire((process.env.REPO ?? '/home/user/work/solarplan-3d/frontend') + '/')('@playwright/test');
const site = process.argv[2];
const b = await chromium.launch({ ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const print = (name, buf) => { const s = buf.toString('base64'); console.log(`PIC ${name} ${s.length}`); for (let i = 0; i < s.length; i += 4000) console.log(`PIC ${name} : ${s.slice(i, i + 4000)}`); };
for (const [name, address, w, h] of JSON.parse(process.env.HALLS)) {
  let p; const t = Date.now();
  try {
    p = await (await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: w, height: h } })).newPage();
    p.on('pageerror', (e) => console.log('!!', name, e.message.slice(0, 200)));
    p.on('console', (m) => m.type() === 'error' && console.log('!!', name, m.text().slice(0, 200)));
    p.on('response', (r) => /designer\/(address-search|buildings|building|aerial|check)/.test(r.url()) && console.log('  ', name, Date.now() - t, 'ms', r.status(), new URL(r.url()).pathname.replace(/[0-9a-f]{12,}/, '…')));
    await p.goto(`${site}/planer?gebaeude=halle#adresse=${encodeURIComponent(address)}`);
    await p.getByText('Ihr Gebäude aus dem amtlichen 3D-Modell').waitFor({ timeout: 45000 }); await p.waitForTimeout(15000);
    print(`${name}-1`, await p.screenshot({ type: 'jpeg', quality: 62 }));
    await p.getByLabel('Planungsschritte').getByRole('listitem').getByRole('button', { name: /^\d\s*Module/ }).click(); await p.waitForTimeout(2500);
    console.log('ROOFS', name, JSON.stringify(await p.getByRole('button', { name: /belegen$/ }).evaluateAll((l) => l.slice(0, 8).map((e) => e.getAttribute('aria-label')))));
    print(`${name}-2`, await p.screenshot({ type: 'jpeg', quality: 62 }));
    await p.getByRole('button', { name: /belegen$/ }).first().click(); await p.waitForTimeout(12000);
    console.log('MODULES', name, await p.getByTestId('module-count').textContent());
    print(`${name}-3`, await p.screenshot({ type: 'jpeg', quality: 80 })); await p.context().close();
  } catch (e) { console.log('!!', name, String(e.message).slice(0, 300)); console.log('TEXT', name, (await p.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 700)); print(`${name}-x`, await p.screenshot({ type: 'jpeg', quality: 62 })); }
}
await b.close();
