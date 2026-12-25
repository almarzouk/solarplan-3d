// Looks at the published site like a visitor: node live.mjs <site> <folder for pictures>. Read-only apart from calculations nobody saves.
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire((process.env.REPO ?? '/home/user/work/solarplan-3d/frontend') + '/')('@playwright/test');
const site = process.argv[2], out = process.argv[3]; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const desktop = { viewport: { width: 1440, height: 900 } };
const phone = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const start = Date.now(); const say = (...a) => console.log(`${((Date.now() - start) / 1000).toFixed(0).padStart(4)} s`, ...a);
async function page(name, options) {
  const c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', baseURL: site, ...options });
  const p = await c.newPage();
  p.on('pageerror', (e) => say('!!', name, 'page error', e.message.slice(0, 200)));
  p.on('console', (m) => m.type() === 'error' && say('!!', name, 'console', m.text().slice(0, 200)));
  p.on('response', (r) => r.status() >= 400 && say('!!', name, r.status(), r.request().method(), new URL(r.url()).pathname));
  p.on('requestfailed', (r) => !/ERR_ABORTED/.test(r.failure()?.errorText ?? '') && say('!!', name, 'failed', new URL(r.url()).pathname, r.failure()?.errorText));
  return p;
}
const shot = (p, n, o = {}) => p.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 70, ...o });
const check = (name, ok, more = '') => say(ok ? 'ok' : '!! NOT OK', name, more);
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
async function part(name, f) { try { await f(); } catch (e) { say('!! NOT OK', name, String(e.message).split('\n').slice(0, 3).join(' | ').slice(0, 400)); } }

async function landing(name, options) {
  const p = await page(name, options); const t = Date.now();
  await p.goto('/'); await p.locator('canvas').first().waitFor({ timeout: 60000 }); const seen = Date.now() - t; await p.waitForTimeout(15000);
  const rest = await p.evaluate(() => { const c = document.querySelector('canvas'); return `${c.width}x${c.height} for ${c.clientWidth}x${c.clientHeight}`; });
  check(name, (await sideways(p)) === 0, `canvas after ${seen} ms, ${rest}, ${await p.locator('h1').innerText()}`); await shot(p, `${name}-0`);
  for (const i of [1, 2, 3, 4]) {
    await p.evaluate((i) => { const q = document.querySelector(`[data-stage="${i}"]`).getBoundingClientRect(); scrollTo({ top: scrollY + q.top + q.height / 2 - innerHeight / 2, behavior: 'instant' }); }, i);
    await p.waitForTimeout(9000); await shot(p, `${name}-${i}`);
  }
  await p.getByRole('button', { name: 'English' }).or(p.getByRole('link', { name: 'English' })).first().click();
  await p.waitForTimeout(1500); await p.evaluate(() => scrollTo(0, 0)); check(`${name} in English`, true, await p.locator('h1').innerText());
  await p.context().close();
}
async function place(name, address, options, hall = false) {
  const p = await page(name, options); const t = Date.now(); let aerial = 'none';
  p.on('response', (r) => { if (r.url().includes('/aerial/')) aerial = `${r.status()} after ${Date.now() - t} ms`; });
  await p.goto(`/planer${hall ? '?gebaeude=halle' : ''}#adresse=${encodeURIComponent(address)}`);
  const mine = p.getByText('Ihr Gebäude aus dem amtlichen 3D-Modell'), other = p.getByText(/nicht erreichbar|Kein amtliches|Klicken Sie auf Ihr Gebäude/);
  await mine.or(other).first().waitFor({ timeout: 100000 }); const seen = Date.now() - t; await p.waitForTimeout(16000);
  check(name, await mine.isVisible(), `after ${seen} ms, aerial ${aerial}, sideways ${await sideways(p)}, ${(await p.getByText(/Geobasis|GeoBasis|LGL/).first().textContent().catch(() => 'no credit'))}`);
  await shot(p, name); await p.context().close();
}
async function plan(name, options) {
  const p = await page(name, options); await p.goto('/planer');
  const step = (n) => p.getByLabel('Planungsschritte').getByRole('listitem').getByRole('button', { name: new RegExp(`^\\d\\s*${n}`) }).click();
  await step('Module'); await p.getByRole('button', { name: /Dachfläche R1.*belegen/ }).click(); await p.waitForTimeout(6000);
  const modules = await p.getByTestId('module-count').textContent(); await shot(p, `${name}-modules`);
  await step('Verbrauch'); await p.getByRole('button', { name: 'Ertrag und Ersparnis berechnen' }).click();
  await p.waitForURL(/\/ergebnis\//, { timeout: 60000 }); const t = Date.now(); await p.getByText('Solarstrom im Jahr').waitFor({ timeout: 90000 });
  const text = (await p.locator('main').innerText()).replace(/\s+/g, ' '); await p.waitForTimeout(8000); await shot(p, `${name}-result`);
  check(name, modules !== '0' && (await sideways(p)) === 0, `${modules} modules, result after ${Date.now() - t - 8000} ms: ${text.match(/Solarstrom im Jahr.{0,90}/)?.[0]}`); await p.context().close();
}
async function login(role, heading, paths) {
  const p = await page(role, desktop); await p.goto('/login'); await p.getByRole('button', { name: `Als ${role} ansehen` }).click();
  await p.getByRole('heading', { level: 1, name: heading }).waitFor({ timeout: 30000 }); check(role, true, new URL(p.url()).pathname); await p.waitForTimeout(3000); await shot(p, `demo-${role}`);
  for (const path of paths) { await p.goto(path); await p.locator('h1').waitFor(); await p.waitForTimeout(2500); say('  ', role, path, '|', await p.locator('h1').innerText(), '| sideways', await sideways(p)); }
  if (role === 'Planer' || role === 'Kundin') {
    const list = await (await p.request.get('/api/v1/projects')).json(); const items = list.items ?? list; let done = 0;
    for (const o of items) {
      const full = await (await p.request.get(`/api/v1/projects/${o.id}`)).json(); const q = full.quotes?.at(-1); if (!q || done) continue; done = 1;
      await p.goto(role === 'Planer' ? `/team/vorgaenge/${o.id}` : `/konto/vorgang/${o.id}`); await p.locator('h1').waitFor(); await p.waitForTimeout(4000); await shot(p, `demo-${role}-order`, { fullPage: true });
      const t = Date.now(); const pdf = await p.request.get(`/api/v1/projects/${o.id}/quotes/${q.number}/pdf`); const body = await pdf.body();
      check(`${role} quote PDF`, pdf.ok() && body.subarray(0, 5).toString() === '%PDF-', `${body.length} bytes, ${Date.now() - t} ms, ${items.length} orders in the list`); fs.writeFileSync(`${out}/quote-${role}.pdf`, body);
    }
    if (!done) say('!! NOT OK', role, 'no order with a quote', items.length);
  }
  const denied = await p.request.post('/api/v1/admin/users', { headers: { origin: site }, data: { name: 'Neu', email: 'neu@example.com', role: 'admin', password: 'x'.repeat(12) } }); check(`${role} cannot write`, denied.status() === 403, denied.status());
  await p.context().close();
}
const health = await (await page('health', {})).request.get('/api/health'); say('health', health.status(), await health.text());
await Promise.all([
  (async () => {
    await part('landing', () => landing('home-desktop', desktop)); await part('landing phone', () => landing('home-phone', phone));
  })(),
  (async () => {
    for (const [n, a] of JSON.parse(process.env.PLACES ?? '[]')) { await part(n, () => place(`${n}-desktop`, a, desktop)); await part(n, () => place(`${n}-phone`, a, phone, true)); }
    await part('plan', () => plan('plan-desktop', desktop)); await part('plan phone', () => plan('plan-phone', phone));
  })(),
  (async () => {
    await part('Kundin', () => login('Kundin', 'Meine Entwürfe', ['/konto']));
    await part('Planer', () => login('Planer', 'Übersicht', ['/team/vorgaenge', '/team/entwuerfe']));
    await part('Monteur', () => login('Monteur', 'Meine Termine', []));
    await part('Verwaltung', () => login('Verwaltung', 'Übersicht', ['/team/katalog', '/team/tarife', '/team/abstaende', '/team/nutzer', '/team/protokoll']));
    const p = await page('pages', phone); for (const u of ['/quellen', '/impressum', '/datenschutz', '/barrierefreiheit', '/registrieren']) { await p.goto(u); await p.locator('h1').waitFor(); say('ok', u, await p.locator('h1').innerText(), '| sideways', await sideways(p)); }
  })(),
]);
await b.close(); say('done');
