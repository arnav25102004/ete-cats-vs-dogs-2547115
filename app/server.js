'use strict';
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const client = require('prom-client');

const VERSION = process.env.APP_VERSION || '1.0.0';
const COMMIT = process.env.GIT_COMMIT || 'dev';
const major = parseInt(VERSION.split('.')[0], 10) || 1;
const cfg = {
  title: process.env.APP_TITLE || "Arnav's Cats vs Dogs Arena",
  banner: process.env.BANNER_TEXT || '',
  theme: process.env.THEME || (major >= 2 ? 'midnight' : 'classic'),
  chaos: process.env.CHAOS_ENABLED === 'true',
  trend: major >= 2,
};
const POD = process.env.HOSTNAME || os.hostname();
let credLoaded = false;
let redisPass;
if (process.env.REDIS_PASSWORD_FILE) {
  try { redisPass = fs.readFileSync(process.env.REDIS_PASSWORD_FILE, 'utf8').trim(); credLoaded = !!redisPass; } catch (e) { credLoaded = false; }
}

// ---- store: Redis or in-memory fallback
const mem = { cat: 0, dog: 0, log: [], matchups: [] };
let redis = null;
if (process.env.REDIS_HOST) {
  const Redis = require('ioredis');
  redis = new Redis({ host: process.env.REDIS_HOST, port: Number(process.env.REDIS_PORT) || 6379, password: redisPass,
    maxRetriesPerRequest: 2, retryStrategy: (n) => Math.min(n * 200, 2000) });
  redis.on('error', () => {});
}
const DEFAULT_MATCHUPS = ['Nap champion: who sleeps better?', 'Best companion for a rainy day', 'Zoomies vs. knocking things off shelves'];
async function getScore() {
  if (!redis) return { cat: mem.cat, dog: mem.dog };
  const [c, d] = await redis.mget('votes:cat', 'votes:dog');
  return { cat: +c || 0, dog: +d || 0 };
}
async function addVote(choice) {
  const entry = JSON.stringify({ t: new Date().toISOString(), choice, pod: POD });
  if (!redis) { mem[choice]++; mem.log.push(entry); return; }
  await redis.multi().incr('votes:' + choice).rpush('votes:log', entry).exec();
}
async function getLog(n) {
  const raw = redis ? await redis.lrange('votes:log', -n, -1) : mem.log.slice(-n);
  return raw.map((x) => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
}
async function getMatchups() {
  let list = redis ? await redis.lrange('matchups', 0, -1) : mem.matchups;
  return list && list.length ? list : DEFAULT_MATCHUPS;
}

// ---- metrics
const reg = new client.Registry();
client.collectDefaultMetrics({ register: reg });
const reqTotal = new client.Counter({ name: 'http_requests_total', help: 'HTTP requests', labelNames: ['method', 'route', 'status'], registers: [reg] });
const reqDur = new client.Histogram({ name: 'http_request_duration_seconds', help: 'HTTP duration', labelNames: ['method', 'route', 'status'], registers: [reg] });
const voteTotal = new client.Counter({ name: 'cvd_votes_total', help: 'Votes', labelNames: ['choice'], registers: [reg] });
voteTotal.inc({ choice: 'cat' }, 0); voteTotal.inc({ choice: 'dog' }, 0);

const app = express();
app.disable('x-powered-by');
app.use(express.json());
let shuttingDown = false;
app.use((req, res, next) => {
  const end = reqDur.startTimer();
  res.on('finish', () => {
    const route = req.route ? req.route.path : (req.path.startsWith('/') && !req.route ? 'static' : req.path);
    const l = { method: req.method, route, status: res.statusCode };
    reqTotal.inc(l); end(l);
  });
  next();
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/ready', async (req, res) => {
  if (shuttingDown) return res.status(503).json({ ready: false, reason: 'shutting down' });
  if (redis) { try { await redis.ping(); } catch (e) { return res.status(503).json({ ready: false, reason: 'redis unavailable' }); } }
  res.json({ ready: true });
});
app.get('/api/info', (req, res) => res.json({
  app: cfg.title, owner: 'Arnav Narula', rollNo: '2547115', version: VERSION, commit: COMMIT, pod: POD,
  theme: cfg.theme, banner: cfg.banner, trend: cfg.trend, store: redis ? 'redis' : 'memory',
  credentialLoaded: credLoaded ? 'yes' : 'no', chaos: cfg.chaos,
}));
app.get('/api/score', async (req, res) => {
  try { res.json({ ...(await getScore()), matchup: pick(await getMatchups()) }); }
  catch (e) { res.status(503).json({ error: 'store unavailable' }); }
});
function pick(l) { return l[Math.floor(Date.now() / 30000) % l.length]; }
app.post('/api/vote', async (req, res) => {
  const choice = req.body && req.body.choice;
  if (choice !== 'cat' && choice !== 'dog') return res.status(400).json({ error: 'choice must be cat or dog' });
  try { await addVote(choice); voteTotal.inc({ choice }); res.json({ ok: true, ...(await getScore()), pod: POD }); }
  catch (e) { res.status(503).json({ error: 'store unavailable' }); }
});
app.get('/api/trend', async (req, res) => {
  try {
    const log = await getLog(200); const buckets = 12; const out = [];
    let cat = 0, dog = 0;
    const slice = Math.max(1, Math.ceil(log.length / buckets));
    for (let i = 0; i < log.length; i += slice) {
      log.slice(i, i + slice).forEach((v) => (v.choice === 'cat' ? cat++ : dog++));
      out.push({ cat, dog });
    }
    res.json({ points: out, total: log.length });
  } catch (e) { res.status(503).json({ error: 'store unavailable' }); }
});
const leak = [];
app.post('/api/chaos/leak', (req, res) => {
  if (!cfg.chaos) return res.status(404).json({ error: 'chaos disabled' });
  leak.push(Buffer.alloc(10 * 1024 * 1024, 1));
  res.json({ leakedMB: leak.length * 10 });
});
app.get('/metrics', async (req, res) => { res.set('Content-Type', reg.contentType); res.end(await reg.metrics()); });
app.use(express.static(path.join(__dirname, 'public')));

const port = +(process.env.PORT || 3000);
if (require.main === module) {
  const server = app.listen(port, () => console.log(`${cfg.title} v${VERSION} (${COMMIT}) on :${port} pod=${POD}`));
  process.on('SIGTERM', () => {
    console.log('SIGTERM: going unready'); shuttingDown = true;
    setTimeout(() => server.close(() => { if (redis) redis.quit().catch(() => {}); process.exit(0); }), 3000);
    setTimeout(() => process.exit(0), 10000).unref();
  });
}
module.exports = { app };
