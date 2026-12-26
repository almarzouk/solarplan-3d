// Are the building models still stored, and how fast does the server hand out the aerial pictures? First answer comes from the survey, second from memory.
const site = process.argv[2]; const times = [];
for (const [name, lat, lon] of [['Rheine', 52.279, 7.44], ['Lingen', 52.523, 7.3215], ['Meppen', 52.6906, 7.2912], ['Bonn', 50.7362, 7.096], ['Neuenkirchen', 52.2437, 7.3645]]) {
  let t = Date.now(); const r = await fetch(`${site}/api/v1/designer/buildings`, { method: 'POST', headers: { 'content-type': 'application/json', origin: site }, body: JSON.stringify({ lat, lon }) });
  const b = await r.json(); console.log('STORED', name, r.status, b.status, (b.items ?? []).length, 'buildings', Date.now() - t, 'ms');
  for (const i of [3, 4, 5]) for (const turn of ['survey', 'memory']) {
    const id = b.items[i]?.id; if (!id) continue; t = Date.now();
    const a = await fetch(`${site}/api/v1/designer/aerial/${id}`); const size = (await a.arrayBuffer()).byteLength; const ms = Date.now() - t; if (turn === 'survey') times.push(ms);
    console.log('STORED   aerial', name, i, turn, a.status, a.headers.get('content-type'), `${Math.round(size / 1024)} KB`, ms, 'ms');
  }
}
console.log('STORED aerial pictures from the survey: slowest', Math.max(...times), 'ms, middle', times.sort((a, b) => a - b)[times.length >> 1], 'ms, of', times.length);
const h = await fetch(`${site}/api/health`); console.log('STORED health', h.status, await h.text(), new Date().toISOString());
