/* API tests against a real Postgres: DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres node tests/api.test.js */
import assert from 'node:assert';
import { Readable } from 'node:stream';
process.env.ADMIN_PASSWORD = 'test-pass-123'; process.env.ADMIN_SESSION_SECRET = 'x'.repeat(40);
if (!process.env.DATABASE_URL) { console.log('skip api tests: no DATABASE_URL'); process.exit(0); }
const collect = (await import('../api/collect.mjs')).default, register = (await import('../api/register.mjs')).default;
const login = (await import('../api/admin/login.mjs')).default, stats = (await import('../api/admin/stats.mjs')).default;
const timeline = (await import('../api/admin/timeline.mjs')).default, exp = (await import('../api/admin/export.mjs')).default;
const { getPool } = await import('../api/_lib/db.mjs');
const call = async (h, { method = 'POST', url = '/', body, headers = {} } = {}) => {
  const req = Readable.from(body ? [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))] : []);
  Object.assign(req, { method, url, headers: { host: 'deck.test', 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/130', 'x-vercel-ip-country': 'CA', 'x-vercel-ip-city': 'Toronto', ...headers } });
  const out = { status: 0, headers: {}, body: '' };
  const res = { statusCode: 200, setHeader: (k, v) => { out.headers[k.toLowerCase()] = v }, end: b => { out.status = res.statusCode; out.body = b } };
  await h(req, res); let j = null; try { j = JSON.parse(out.body) } catch {} return { ...out, json: j };
};
let n = 0; const t = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { console.log('FAIL', name, e.message); process.exitCode = 1 } };
const pool = getPool(); await pool.query('drop table if exists og_events, og_sessions, og_visitors, og_leads');
const vid = 'v-' + Math.random().toString(36).slice(2, 12), sid = 's-' + Math.random().toString(36).slice(2, 12), now = Date.now();
await t('collect rejects GET and bad ids', async () => { assert.equal((await call(collect, { method: 'GET' })).status, 405); assert.equal((await call(collect, { body: { vid: 'x', sid: 'y' } })).status, 400) });
await t('collect rejects cross-origin', async () => { assert.equal((await call(collect, { body: { vid, sid }, headers: { origin: 'https://evil.example' } })).status, 403) });
await t('collect skips bots', async () => { const r = await call(collect, { body: { vid, sid }, headers: { 'user-agent': 'Googlebot/2.1' } }); assert.equal(r.json.skipped, 'bot') });
await t('collect stores session and events', async () => {
  const ev = [{ t: now, n: 'session_start', s: 'cover', i: 0 }, { t: now + 1000, n: 'slide_view', s: 'cover', i: 0 }, { t: now + 5000, n: 'slide_dwell', s: 'cover', i: 0, x: 4000 },
    { t: now + 5000, n: 'slide_view', s: 'planner', i: 28 }, { t: now + 6000, n: 'click', s: 'planner', l: 'Copy summary' }, { t: now + 7000, n: 'planner_change', s: 'planner', l: 'objective', v: 'engagement' },
    { t: now + 9000, n: 'slide_dwell', s: 'planner', i: 28, x: 4000 }, { t: now + 9500, n: 'slide_view', s: 'close', i: 33 }, { n: 'BAD NAME' }, { t: now, n: 'js_error', l: 'TypeError: x', v: 'index.html:12' }];
  const r = await call(collect, { body: { vid, sid, ref: 'talon', ctx: { utm_source: 'email', landing: 'cover', viewport: '1440x900', referrer: 'mail.google.com' }, duration: 9500, maxIndex: 33, events: ev }, headers: { origin: 'https://deck.test' } });
  assert.equal(r.status, 200); assert.equal(r.json.n, 9);
  const s = (await pool.query('select * from og_sessions where sid=$1', [sid])).rows[0]; assert.equal(s.country, 'CA'); assert.equal(s.device, 'desktop'); assert.equal(s.max_index, 33);
});
await t('collect second batch updates duration, not duplicates session', async () => { await call(collect, { body: { vid, sid, duration: 20000, maxIndex: 10, events: [] } }); const s = (await pool.query('select duration_ms,max_index from og_sessions where sid=$1', [sid])).rows[0]; assert.equal(s.duration_ms, 20000); assert.equal(s.max_index, 33) });
await t('oversized body rejected', async () => { const r = await call(collect, { body: 'x'.repeat(200000) }); assert.equal(r.status, 413) });
await t('register validates', async () => { const r = await call(register, { body: { vid, name: 'A', email: 'nope', company: 'X' } }); assert.equal(r.status, 400) });
await t('register saves lead and upserts', async () => {
  let r = await call(register, { body: { vid, sid, name: 'Daniel Mak', email: 'Daniel@Talon.ca', company: 'Talon', client: 'Uber', consent: true, draw: true, ref: 'talon' } }); assert.equal(r.status, 200);
  r = await call(register, { body: { vid, sid, name: 'Daniel Mak', email: 'daniel@talon.ca', company: 'Talon Canada', client: '', consent: false, draw: false } }); assert.equal(r.status, 200);
  const l = (await pool.query('select * from og_leads where vid=$1', [vid])).rows; assert.equal(l.length, 1); assert.equal(l[0].company, 'Talon Canada'); assert.equal(l[0].draw_entry, true); assert.equal(l[0].email, 'daniel@talon.ca');
});
await t('honeypot ignored', async () => { const r = await call(register, { body: { vid: 'v-honeypot01', website: 'spam', name: 'x', email: 'a@b.co', company: 'c' } }); assert.equal(r.status, 200); assert.equal((await pool.query("select count(*) from og_leads where vid='v-honeypot01'")).rows[0].count, '0') });
await t('admin endpoints need login', async () => { assert.equal((await call(stats, { method: 'GET', url: '/api/admin/stats' })).status, 401) });
let cookie;
await t('wrong password rejected', async () => { const r = await call(login, { body: { password: 'nope' } }); assert.equal(r.status, 401) });
await t('login sets HttpOnly cookie', async () => { const r = await call(login, { body: { password: 'test-pass-123' }, headers: { 'x-forwarded-proto': 'https' } }); assert.equal(r.status, 200); const c = r.headers['set-cookie']; assert(/HttpOnly/.test(c[0]) && /Secure/.test(c[0])); cookie = c[0].split(';')[0] });
await t('forged cookie rejected', async () => { const r = await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie: 'og_admin=9999999999999.abc' } }); assert.equal(r.status, 401) });
await t('stats aggregates', async () => {
  const r = await call(stats, { method: 'GET', url: '/api/admin/stats?days=30', headers: { cookie } }); assert.equal(r.status, 200, r.body);
  const j = r.json; assert.equal(j.kpis.sessions, 1); assert.equal(j.kpis.visitors, 1); assert.equal(j.kpis.completed, 1); assert.equal(j.kpis.planner_sessions, 1); assert.equal(j.kpis.leads, 1);
  const pl = j.slides.find(s => s.slide === 'planner'); assert.equal(pl.avg_dwell, 4000); assert.equal(j.slides.find(s => s.slide === 'close').exits, 1);
  assert.equal(j.clicks[0].label, 'Copy summary'); assert.equal(j.leads[0].company, 'Talon Canada'); assert.equal(j.leads[0].slides, 3); assert.equal(j.errors.length, 1);
  assert(!/NaN/.test(r.body));
});
await t('internal sessions excluded by default', async () => {
  const s2 = 's-internal001'; await call(collect, { body: { vid: 'v-internal01', sid: s2, internal: true, events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  let j = (await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie } })).json; assert.equal(j.kpis.sessions, 1);
  j = (await call(stats, { method: 'GET', url: '/api/admin/stats?internal=1', headers: { cookie } })).json; assert.equal(j.kpis.sessions, 2);
});
await t('timeline by lead', async () => { const id = (await pool.query('select id from og_leads where vid=$1', [vid])).rows[0].id; const j = (await call(timeline, { method: 'GET', url: '/api/admin/timeline?lead=' + id, headers: { cookie } })).json; assert.equal(j.sessions.length, 1); assert(j.events.length >= 8) });
await t('csv export escapes formulas', async () => {
  await call(register, { body: { vid: 'v-formula001', name: '=HYPERLINK("x")', email: 'f@x.co', company: 'Co' } });
  const r = await call(exp, { method: 'GET', url: '/api/admin/export?type=leads', headers: { cookie } }); assert.equal(r.status, 200); assert(r.body.includes(`"'=HYPERLINK(""x"")"`));
});
await pool.end(); console.log(n + ' passed');
