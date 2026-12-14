// Sends steady GET /api/info requests; counts total, failed, responses per version. Zero dependencies.
const url = process.argv[2] || 'http://localhost:8088/api/info';
const seconds = +(process.argv[3] || 60);
const intervalMs = +(process.argv[4] || 100);
const out = process.argv[5];
const byVersion = {}; let total = 0, failed = 0; const pods = new Set();
const end = Date.now() + seconds * 1000;
console.log(`load: ${url} for ${seconds}s every ${intervalMs}ms`);
while (Date.now() < end) {
  total++;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { Connection: 'close' } });
    if (!r.ok) throw new Error('status ' + r.status);
    const j = await r.json(); byVersion[j.version] = (byVersion[j.version] || 0) + 1; pods.add(j.pod);
  } catch (e) { failed++; }
  await new Promise((r) => setTimeout(r, intervalMs));
}
const res = { url, total, failed, succeeded: total - failed, byVersion, distinctPods: pods.size };
console.log(JSON.stringify(res, null, 2));
if (out) (await import('node:fs')).writeFileSync(out, JSON.stringify(res, null, 2));
