// Builds src/lib/example.json: the house on the landing page, with modules and figures calculated by the real API.
// Run it again after a change to the engine: node tools/make-example.mjs (API and worker must be running).
import { writeFile } from 'node:fs/promises';

const API = process.env.API_URL ?? 'http://localhost:8880';
const post = async (path, body) => {
  const r = await fetch(`${API}/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const design = {
  segment: 'home',
  location: { lat: 50.735, lon: 7.1, label: 'Bonn', state: 'NW' },
  building: { source: 'manual', footprint: [[-6.5, -4.6], [6.5, -4.6], [6.5, 4.6], [-6.5, 4.6]], roof: 'gable', eave_height: 5.4, pitch: 40, azimuth: 180, party_edges: [] },
  roof_obstacles: [
    { id: 'O1', face: 'R1', kind: 'window', x: 10.2, y: 2.6, w: 0.94, h: 1.4, height: 0 },
    { id: 'O2', face: 'R2', kind: 'chimney', x: 3.2, y: 4.6, w: 0.7, h: 0.7, height: 1.3 },
  ],
  trees: [{ id: 'T1', x: 8.5, y: -8.5, height: 10.5, radius: 2.8 }, { id: 'T2', x: 12.5, y: 6, height: 9, radius: 2.8 }],
  boxes: [], module_type: 'SP-440B', areas: [], modules: [],
  demand: { kind: 'household', annual_kwh: 4500 }, battery_kwh: 10, price_ct: 33, commissioning: '2027-03-01',
};
const area = { id: 'A1', face: 'R1', polygon: null, mode: 'flush', orientation: 'portrait', tilt: 13, row_gap: null, align: 'building' };
design.modules = (await post('/designer/fill', { design, area })).modules;
design.areas = [area];
const { building } = await post('/designer/check', design);
let sim = await post('/simulations', design);
while (sim.status === 'queued' || sim.status === 'running') {
  await new Promise((r) => setTimeout(r, 1500));
  sim = await (await fetch(`${API}/api/v1/simulations/${sim.id}`)).json();
}
if (sim.status !== 'done') throw new Error(sim.error);
const { kwp, module_count, pv_kwh, load_kwh, autarky, first_year_benefit, payback_years, shading_loss, monthly, modules, module_shading, inverter, assumptions } = sim.result;
const figures = {
  kwp, module_count, pv_kwh, load_kwh, autarky, first_year_benefit, payback_years, shading_loss,
  monthly: { pv: monthly.pv, load: monthly.load, import: monthly.import },
  modules, module_shading, inverter, weather_years: assumptions.weather.years,
};
await writeFile(new URL('../src/lib/example.json', import.meta.url), JSON.stringify({ design: sim.input, building, figures }));
console.log(kwp, module_count, pv_kwh, autarky, payback_years, assumptions.weather);
