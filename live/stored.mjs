// Are the building models still stored after the nightly reset? A missing tile would answer "pending" first.
const site = process.argv[2];
for (const [name, lat, lon] of [['Rheine', 52.279, 7.44], ['Lingen', 52.523, 7.3215], ['Meppen', 52.6906, 7.2912], ['Bonn', 50.7362, 7.096], ['Neuenkirchen', 52.2437, 7.3645]]) {
  const t = Date.now(); const r = await fetch(`${site}/api/v1/designer/buildings`, { method: 'POST', headers: { 'content-type': 'application/json', origin: site }, body: JSON.stringify({ lat, lon }) });
  const b = await r.json(); console.log('STORED', name, r.status, b.status, (b.items ?? []).length, 'buildings', Date.now() - t, 'ms');
}
const h = await fetch(`${site}/api/health`); console.log('STORED health', h.status, await h.text(), new Date().toISOString());
