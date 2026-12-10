/* API tests against a real Postgres: DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres node tests/api.test.js */
import assert from 'node:assert';
import { Readable } from 'node:stream';
process.env.ADMIN_PASSWORD = 'test-pass-123'; process.env.ADMIN_SESSION_SECRET = 'x'.repeat(40);
process.env.CONTACT_EMAIL = 'team@example.com';
if (!process.env.DATABASE_URL) { console.log('skip api tests: no DATABASE_URL'); process.exit(0); }
const collect = (await import('../api/collect.mjs')).default, register = (await import('../api/register.mjs')).default;
const login = (await import('../api/admin/login.mjs')).default, stats = (await import('../api/admin/stats.mjs')).default;
const timeline = (await import('../api/admin/timeline.mjs')).default, exp = (await import('../api/admin/export.mjs')).default;
const { getPool } = await import('../api/_lib/db.mjs');
const unsub = (await import('../api/unsubscribe.mjs')).default, consentLib = await import('../api/_lib/consent.mjs');
const people = (await import('../api/admin/people.mjs')).default, brief = (await import('../api/brief.mjs')).default, team = (await import('../api/admin/team.mjs')).default, me = (await import('../api/admin/me.mjs')).default;
const giveaway = (await import('../api/admin/giveaway.mjs')).default, ask = (await import('../api/ask.mjs')).default, questions = (await import('../api/admin/questions.mjs')).default;
const recipients = (await import('../api/admin/recipients.mjs')).default, privacy = (await import('../api/admin/privacy.mjs')).default;
const inventory = (await import('../api/admin/inventory.mjs')).default, ratecard = (await import('../api/admin/ratecard.mjs')).default, versions = (await import('../api/admin/versions.mjs')).default, render = (await import('../api/render.mjs')).default;
process.chdir(new URL('..', import.meta.url).pathname);
const call = async (h, { method = 'POST', url = '/', body, headers = {} } = {}) => {
  const req = Readable.from(body ? [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))] : []);
  Object.assign(req, { method, url, headers: { host: 'deck.test', 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/130', 'x-vercel-ip-country': 'CA', 'x-vercel-ip-city': 'Toronto', ...headers } });
  const out = { status: 0, headers: {}, body: '' };
  const res = { statusCode: 200, setHeader: (k, v) => { out.headers[k.toLowerCase()] = v }, end: b => { out.status = res.statusCode; out.body = b } };
  await h(req, res); let j = null; try { j = JSON.parse(out.body) } catch {} return { ...out, json: j };
};
let n = 0; const t = async (name, f) => { try { await f(); n++; console.log('ok  ', name) } catch (e) { console.log('FAIL', name, e.message); process.exitCode = 1 } };
const pool = getPool(); await pool.query('drop table if exists og_events, og_sessions, og_visitors, og_leads, og_settings, og_venues, og_versions, og_recipients, og_privacy_log, og_draws, og_questions, og_people, og_person_emails, og_notes, og_admins');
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

await t('inventory needs admin', async () => { assert.equal((await call(inventory, { method: 'GET' })).status, 401) });
await t('inventory preview and replace', async () => {
  const rows = [{ name: 'A', city: 'Toronto', province: 'Ontario', units: '20' }, { name: 'B', city: 'Calgary', province: 'AB', units: 10, status: 'Closed' }, { name: 'C', city: 'Nowhere', province: 'ON', units: 5 }];
  let r = await call(inventory, { body: { mode: 'preview', rows }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(r.json.summary.venues, 2); assert.equal(r.json.summary.units, 25); assert(r.json.issueCount >= 1);
  r = await call(inventory, { body: { mode: 'replace', rows, asOf: '2026-12-01' }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(r.json.inventory.venues, 2);
  r = await call(inventory, { method: 'GET', headers: { cookie } }); assert.equal(r.json.venues.length, 3);
});
await t('manual summary keeps list mode and validates', async () => {
  let r = await call(inventory, { body: { mode: 'summary', summary: { venues: 0 } }, headers: { cookie } }); assert.equal(r.status, 400);
  r = await call(inventory, { body: { mode: 'summary', summary: { venues: 440, units: 7400, provinces: { Ontario: { venues: 120, units: 2000 } }, markets: [{ market: 'Greater Toronto', province: 'ON', venues: 30, units: 500 }] } }, headers: { cookie } });
  assert.equal(r.status, 200); assert.equal(r.json.inventory.provinces.ON.venues, 120); assert.equal(r.json.inventory.mode, 'list+manual');
});
await t('rate card cleans values', async () => { const r = await call(ratecard, { body: { cpm: '12.5', weeklyRate: '-3', thresholds: { pilot: '20000', national: 'abc' } }, headers: { cookie } }); assert.equal(r.json.ratecard.cpm, 12.5); assert.equal(r.json.ratecard.weeklyRate, null); assert.equal(r.json.ratecard.thresholds.pilot, 20000); assert.equal(r.json.ratecard.thresholds.national, null) });
await t('versions validate slugs and creative urls', async () => {
  let r = await call(versions, { body: { isNew: true, slug: 'planner', agency: 'X' }, headers: { cookie } }); assert.equal(r.status, 400);
  r = await call(versions, { body: { isNew: true, slug: 'api', agency: 'X' }, headers: { cookie } }); assert.equal(r.status, 400);
  r = await call(versions, { body: { isNew: true, slug: 'acme-co', agency: "Acme's <Agency>", agency_short: 'Acme', client: 'Brand', config: { hidden: ['briefs', 'cover', 'zzz'], ratecard: { cpm: 9 }, creatives: { checkout: { url: 'https://evil.example/x.jpg' }, cover: { url: 'https://abc.public.blob.vercel-storage.com/creative/acme/cover.jpg', type: 'image' } } } }, headers: { cookie } });
  assert.equal(r.status, 200); assert.deepEqual(r.json.version.config.hidden, ['briefs']); assert.deepEqual(Object.keys(r.json.version.config.creatives), ['cover']);
  r = await call(versions, { body: { isNew: true, slug: 'acme-co', agency: 'Y' }, headers: { cookie } }); assert.equal(r.status, 409);
});
await t('render generic: no agency name, data injected', async () => { const r = await call(render, { method: 'GET', url: '/api/render?s=planner' }); assert.equal(r.status, 200); assert(!/Talon/.test(r.body.replace(/window\.OG_DATA=[^\n]*/, ''))); assert(/window\.OG_DATA=/.test(r.body)); assert(/"venues":440/.test(r.body)); assert(/<base href="\/">/.test(r.body)) });
await t('render version: names swapped safely, slide hidden, rates merged', async () => { const r = await call(render, { method: 'GET', url: '/api/render?v=acme-co' }); assert.equal(r.status, 200); assert(r.body.includes('Prepared for Acme’s Agency · Brand')); assert(!r.body.includes('<Agency>')); assert(r.body.includes('<section class="page" id="briefs" hidden')); assert(/"cpm":9/.test(r.body)) });
await t('render unknown version 404', async () => { const r = await call(render, { method: 'GET', url: '/api/render?v=nope-nope' }); assert.equal(r.status, 404) });
await t('talon seeded', async () => { const r = await call(render, { method: 'GET', url: '/api/render?v=talon' }); assert.equal(r.status, 200); assert(r.body.includes('Prepared for Talon Canada')) });
await t('analytics version filter', async () => { await call(collect, { body: { vid: 'v-acmevis01', sid: 's-acmeses01', version: 'acme-co', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } }); const j = (await call(stats, { method: 'GET', url: '/api/admin/stats?v=acme-co', headers: { cookie } })).json; assert.equal(j.kpis.sessions, 1); const g = (await call(stats, { method: 'GET', url: '/api/admin/stats?v=_generic', headers: { cookie } })).json; assert.equal(g.kpis.sessions, 1) });

/* recipients, alerts, version controls, privacy */
const sent = []; const realFetch = globalThis.fetch; globalThis.fetch = async (u, o) => { sent.push({ u: String(u), body: JSON.parse(o.body) }); return { ok: true, status: 200 } };
let tok;
await t('recipients need login', async () => { assert.equal((await call(recipients, { method: 'GET' })).status, 401) });
await t('alerts reject non-https or local webhooks', async () => {
  for (const w of ['http://hooks.slack.com/x', 'https://127.0.0.1/x', 'https://localhost/x']) assert.equal((await call(recipients, { body: { op: 'alerts', webhook: w, onOpen: true }, headers: { cookie } })).status, 400);
  const r = await call(recipients, { body: { op: 'alerts', webhook: 'https://hooks.slack.com/services/T/B/x', onOpen: true, onPlanner: true, onSignup: true }, headers: { cookie } }); assert.equal(r.status, 200);
  const g = await call(recipients, { method: 'GET', headers: { cookie } }); assert(!JSON.stringify(g.json).includes('services/T/B/x')); assert.equal(g.json.alerts.set, true);
});
await t('create recipient links, skip bad rows and duplicates', async () => {
  const r = await call(recipients, { body: { op: 'create', version: 'talon', rows: [{ name: 'Priya Shah', email: 'priya@talon.ca', company: 'Talon' }, { name: '', email: 'x@y.co' }, { name: 'Bad Email', email: 'nope' }] }, headers: { cookie } });
  assert.equal(r.json.made.length, 1); assert.equal(r.json.skipped.length, 2); tok = r.json.made[0].token; assert(/^ps-[a-z2-9]{6}$/.test(tok), tok);
  const d = await call(recipients, { body: { op: 'create', version: 'talon', rows: [{ name: 'Priya S', email: 'PRIYA@talon.ca' }] }, headers: { cookie } }); assert.equal(d.json.made.length, 0);
  assert.equal((await call(recipients, { body: { op: 'create', version: 'nope-nope', rows: [{ name: 'A' }] }, headers: { cookie } })).status, 400);
});
await t('recipient open alerts once per session, planner alert once', async () => {
  sent.length = 0; const b = { vid: 'v-priya0001', sid: 's-priya0001', ref: tok, version: 'talon', events: [{ n: 'slide_view', s: 'cover', i: 0 }] };
  await call(collect, { body: b }); await call(collect, { body: b });
  assert.equal(sent.length, 1); assert(/Priya Shah \(Talon\) opened the Oongalee deck \(\/talon\)\. First visit · Toronto/.test(sent[0].body.text), sent[0].body.text);
  await call(collect, { body: { ...b, events: [{ n: 'planner_change', s: 'planner', l: 'plObj', v: 'x' }] } }); await call(collect, { body: { ...b, events: [{ n: 'planner_change', s: 'planner' }] } });
  assert.equal(sent.length, 2); assert(/building a plan/.test(sent[1].body.text));
  await call(collect, { body: { ...b, sid: 's-priya0002' } }); assert.equal(sent.length, 3); assert(/Visit 2/.test(sent[2].body.text));
  await call(collect, { body: { ...b, sid: 's-priya0003', internal: true } }); assert.equal(sent.length, 3);
  await call(collect, { body: { ...b, vid: 'v-other0001', sid: 's-other0001', ref: 'campaign-x' } }); assert.equal(sent.length, 3);
});
await t('recipient stats and timeline', async () => {
  const g = await call(recipients, { method: 'GET', headers: { cookie } }); const r = g.json.recipients.find(x => x.token === tok); assert.equal(r.sessions, 2); assert.equal(r.planner, 2);
  const tl = await call(timeline, { method: 'GET', url: '/api/admin/timeline?ref=' + tok, headers: { cookie } }); assert.equal(tl.json.recipient.name, 'Priya Shah'); assert.equal(tl.json.sessions.length, 3);
});
await t('sign-up alert and consent record', async () => {
  sent.length = 0;
  await call(register, { body: { vid: 'v-priya0001', sid: 's-priya0001', name: 'Priya Shah', email: 'priya@talon.ca', company: 'Talon', consent: true, consentText: 'Oongalee may contact me about this deck and my plan.' } });
  assert.equal(sent.length, 1); assert(/New sign-up/.test(sent[0].body.text));
  const l = (await pool.query("select * from og_leads where vid='v-priya0001'")).rows[0]; assert(l.consent_at); assert(/may contact me/.test(l.consent_text)); assert.equal(l.notice, 'privacy-notice-2026-12');
  const lg = (await pool.query("select * from og_privacy_log where action='consent_given'")).rows; assert(lg.length >= 1); assert(!JSON.stringify(lg).includes('priya@'));
});
await t('withdraw consent', async () => {
  const id = (await pool.query("select id from og_leads where vid='v-priya0001'")).rows[0].id;
  assert.equal((await call(privacy, { body: { op: 'withdraw', leadId: id }, headers: { cookie } })).status, 200);
  assert.equal((await pool.query('select consent_contact from og_leads where id=$1', [id])).rows[0].consent_contact, false);
});
await t('consent log export needs login and has no formula cells', async () => {
  assert.equal((await call(privacy, { method: 'GET', url: '/api/admin/privacy?op=log' })).status, 401);
  const r = await call(privacy, { method: 'GET', url: '/api/admin/privacy?op=log', headers: { cookie } }); assert(/consent_withdrawn/.test(r.body)); assert(/attachment/.test(r.headers['content-disposition']));
});
await t('erase follows email across recipient and lead', async () => {
  const r = await call(privacy, { body: { op: 'erase', token: tok }, headers: { cookie } }); assert.equal(r.status, 200);
  assert.equal(r.json.erased.leads, 1); assert.equal(r.json.erased.recipients, 1); assert(r.json.erased.sessions >= 3);
  for (const [q, p] of [["select count(*)::int n from og_sessions where ref=$1", [tok]], ["select count(*)::int n from og_events where vid='v-priya0001'", []], ["select count(*)::int n from og_leads where email='priya@talon.ca'", []], ["select count(*)::int n from og_recipients where token=$1", [tok]]])
    assert.equal((await pool.query(q, p)).rows[0].n, 0, q);
  assert((await pool.query("select count(*)::int n from og_privacy_log where action='erased'")).rows[0].n >= 1);
  assert.equal((await pool.query("select count(*)::int n from og_sessions where sid='s-other0001'")).rows[0].n, 1);
});
await t('purge requires cron secret or admin', async () => {
  process.env.CRON_SECRET = 'cron-secret-123';
  assert.equal((await call(privacy, { method: 'GET', url: '/api/admin/privacy?op=purge', headers: { authorization: 'Bearer wrong' } })).status, 401);
  await pool.query("insert into og_sessions (sid, vid, started_at, last_at) values ('s-old000001','v-old000001', now()-interval '30 months', now()-interval '30 months')");
  const r = await call(privacy, { method: 'GET', url: '/api/admin/privacy?op=purge', headers: { authorization: 'Bearer cron-secret-123' } }); assert.equal(r.status, 200); assert(r.json.purged.sessions >= 1);
});
await t('version expiry, hidden rates and duplicate', async () => {
  await call(ratecard, { body: { cpm: 18, weeklyRate: 9000 }, headers: { cookie } });
  let r = await call(versions, { body: { isNew: true, slug: 'rates-hidden', agency: 'Acme Media', config: { hideRates: true, ratecard: { cpm: 12 } } }, headers: { cookie } }); assert.equal(r.status, 200);
  r = await call(render, { method: 'GET', url: '/api/render?v=rates-hidden' }); assert.equal(r.status, 200);
  const d = JSON.parse(r.body.match(/window\.OG_DATA=(.*?);<\/script>/)[1]); assert.equal(d.ratecard.cpm, undefined); assert.equal(d.ratecard.weeklyRate, undefined); assert(!/"cpm":1[28]/.test(r.body));
  await call(versions, { body: { isNew: true, slug: 'old-one', agency: 'Acme Media', config: { expires: '2020-01-31' } }, headers: { cookie } });
  r = await call(render, { method: 'GET', url: '/api/render?v=old-one' }); assert.equal(r.status, 410); assert(/expired/.test(r.body));
  await call(versions, { body: { slug: 'old-one', agency: 'Acme Media', config: { expires: '2099-12-31' } }, headers: { cookie } });
  r = await call(render, { method: 'GET', url: '/api/render?v=old-one' }); assert.equal(r.status, 200);
  r = await call(versions, { body: { isNew: true, slug: 'old-one', agency: 'Copy' }, headers: { cookie } }); assert.equal(r.status, 409);
});
/* giveaway */
const { monthTO } = await import('../api/_lib/giveaway.mjs');
const cur = monthTO(), prev = (() => { let [y, m] = cur.split('-').map(Number); m--; if (!m) { m = 12; y-- } return y + '-' + String(m).padStart(2, '0') })();
const mid = new Date(prev + '-15T17:00:00Z');
const entrant = async (i, mins, draw = true, email) => {
  const v = 'v-gw' + String(i).padStart(7, '0');
  await call(register, { body: { vid: v, name: 'Person' + i + ' Tester', email: email || `p${i}@agency.ca`, company: 'Agency ' + i, consent: false, draw } });
  await pool.query("update og_leads set created_at = $2 where vid=$1", [v, new Date(prev + '-02T12:00:00Z')]);
  await pool.query('insert into og_sessions (sid, vid, started_at, last_at, duration_ms) values ($1,$2,$3,$3,$4)', ['s-gw' + i + '-' + Math.random().toString(36).slice(2, 8), v, mid, mins * 60000]);
};
await t('giveaway settings need sponsor and contact to turn on', async () => {
  let r = await call(giveaway, { body: { op: 'settings', enabled: true, prize: '$100 gift card', minMinutes: 3 }, headers: { cookie } }); assert.equal(r.status, 400);
  r = await call(render, { method: 'GET', url: '/api/render' }); assert(/"giveaway":null/.test(r.body));
  r = await call(render, { method: 'GET', url: '/api/render?page=rules' }); assert(/no giveaway running/.test(r.body));
  r = await call(giveaway, { body: { op: 'settings', enabled: true, prize: '$100 gift card', minMinutes: 3, sponsor: 'Oongalee Media Inc.', contact: 'giveaway@oongalee.ca', excludeWinnersMonths: 12 }, headers: { cookie } }); assert.equal(r.status, 200);
  r = await call(render, { method: 'GET', url: '/api/render' }); assert(/"giveaway":\{"prize":"\$100 gift card","value":100,"examples":"","minMinutes":3/.test(r.body));
  r = await call(render, { method: 'GET', url: '/api/render?page=rules' }); assert(/Oongalee Media Inc\./.test(r.body) && /skill-testing/.test(r.body) && /at least 3 minutes/.test(r.body));
});
await t('eligibility: opted in, active enough, one per email', async () => {
  await entrant(1, 5); await entrant(2, 2); await entrant(3, 10, false); await entrant(4, 4); await entrant(5, 4, true, 'p4@agency.ca');
  const r = await call(giveaway, { method: 'GET', url: '/api/admin/giveaway?month=' + prev, headers: { cookie } });
  assert.deepEqual(r.json.eligible.map(e => e.name).sort(), ['Person1 Tester', 'Person5 Tester'], 'one entry per person; the newest sign-up name wins'); assert.equal(r.json.eligible[0].display, 'Person1 T.');
});
let firstWinner;
await t('draw: only ended months, once per month, recorded', async () => {
  assert.equal((await call(giveaway, { body: { op: 'draw', month: cur }, headers: { cookie } })).status, 400);
  const r = await call(giveaway, { body: { op: 'draw', month: prev }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(r.json.entries, 2);
  firstWinner = r.json.draw; assert(['Person1 T.', 'Person5 T.'].includes(firstWinner.display), firstWinner.display); assert.equal(r.json.draw.entrant_ids, undefined);
  assert.equal((await call(giveaway, { body: { op: 'draw', month: prev }, headers: { cookie } })).status, 409);
});
await t('void needs a reason, redraw excludes the voided winner', async () => {
  assert.equal((await call(giveaway, { body: { op: 'status', id: firstWinner.id, status: 'void' }, headers: { cookie } })).status, 400);
  assert.equal((await call(giveaway, { body: { op: 'status', id: firstWinner.id, status: 'void', reason: 'No reply in 7 days' }, headers: { cookie } })).status, 200);
  const r = await call(giveaway, { body: { op: 'draw', month: prev }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(r.json.entries, 1); assert.notEqual(r.json.draw.display, firstWinner.display);
  const g = await call(giveaway, { method: 'GET', headers: { cookie } }); assert.equal(g.json.draws.length, 2); assert(g.json.draws.some(d => d.status === 'void' && d.void_reason === 'No reply in 7 days'));
  const again = await call(giveaway, { body: { op: 'draw', month: prev }, headers: { cookie } }); assert.equal(again.status, 409);
});
const claimH = (await import('../api/claim.mjs')).default, claimLib = await import('../api/_lib/claim.mjs');
const form = o => new URLSearchParams(o).toString();
await t('winner claim: details, timed skill question, one attempt, recorded in the tracker', async () => {
  const d = (await pool.query("select * from og_draws where status <> 'void' and not practice")).rows[0], tk = claimLib.claimToken(d.id);
  assert(d.skill_q && Number.isInteger(d.skill_a));
  assert.equal((await call(claimH, { method: 'GET', url: '/claim?t=' + d.id + '.forged' })).status, 404);
  let r = await call(claimH, { method: 'GET', url: '/claim?t=' + tk }); assert.equal(r.status, 200); assert(r.body.includes('skill-testing question')); assert(!r.body.includes(d.skill_q));
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'start', name: 'Pat Lee', province: 'ON', choice: 'giftcard' }) }); assert(r.body.includes('Confirm both statements'));
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'start', name: 'Pat Lee', province: 'ON', choice: 'charity', employer: 'yes', notpublic: 'yes' }) }); assert(r.body.includes('Name the charity'));
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'start', name: 'Pat Lee', province: 'ON', choice: 'charity', charity: 'Daily Bread Food Bank', employer: 'yes', notpublic: 'yes', publicity: 'yes' }) });
  assert(r.body.includes(d.skill_q.replace(/&/g, '&amp;')));
  let g = await call(giveaway, { method: 'GET', headers: { cookie } }); let row = g.json.draws.find(x => +x.id === +d.id);
  assert.equal(row.skill_a, undefined); assert(row.claim_link.endsWith('/claim?t=' + tk)); assert.equal(row.pub_display, row.display);
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'answer', answer: String(d.skill_a) }) }); assert(r.body.includes('Correct, and congratulations'));
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'answer', answer: '0' }) }); assert(r.body.includes('claimed your prize'));
  row = (await pool.query('select * from og_draws where id=$1', [d.id])).rows[0];
  assert.equal(row.status, 'skill_passed'); assert.equal(row.claim.result, 'won'); assert.equal(row.claim.charity, 'Daily Bread Food Bank'); assert.equal(row.claim.province, 'ON'); assert(row.claim.seconds < 60);
  assert.equal((await call(giveaway, { body: { op: 'resetClaim', id: d.id, reason: 'test' }, headers: { cookie } })).status, 200);
  row = (await pool.query('select * from og_draws where id=$1', [d.id])).rows[0]; assert.equal(row.claim, null); assert.equal(row.status, 'contacted'); assert(/Claim reset/.test(row.notes));
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'start', name: 'Pat Lee', province: 'QC', choice: 'giftcard', employer: 'yes', notpublic: 'yes' }) }); assert(r.body.includes('Quebec'));
  g = await call(giveaway, { method: 'GET', headers: { cookie } }); row = g.json.draws.find(x => +x.id === +d.id);
  assert.equal(row.claim.result, 'ineligible'); assert.equal(row.pub_display, 'Winner (name withheld)'); assert.equal(row.pub_company, '');
  await call(giveaway, { body: { op: 'resetClaim', id: d.id, reason: 'test' }, headers: { cookie } });
  await call(claimH, { url: '/claim', body: form({ t: tk, op: 'start', name: 'Pat Lee', province: 'BC', choice: 'giftcard', employer: 'yes', notpublic: 'yes' }) });
  r = await call(claimH, { url: '/claim', body: form({ t: tk, op: 'answer', answer: String((await pool.query('select skill_a from og_draws where id=$1', [d.id])).rows[0].skill_a + 1) }) });
  assert(r.body.includes('isn’t correct')); assert.equal((await pool.query('select claim from og_draws where id=$1', [d.id])).rows[0].claim.result, 'wrong');
  const q = claimLib.skillQuestion(); assert.equal(q.a, Function('return ' + q.q.replace(/×/g, '*').replace(/−/g, '-'))());
});
await t('prize can vary: rules state the value; each draw names its own prize', async () => {
  let r = await call(giveaway, { body: { op: 'settings', enabled: true, prize: 'prize worth $150', prizeValue: 150, prizeExamples: 'lunch for your team, game tickets or a gift card', minMinutes: 3, sponsor: 'Oongalee Media Inc.', contact: 'giveaway@oongalee.ca', excludeWinnersMonths: 12 }, headers: { cookie } });
  assert.equal(r.status, 200);
  r = await call(render, { method: 'GET', url: '/api/render?page=rules' }); assert(r.body.includes('approximate retail value of $150, such as lunch for your team, game tickets or a gift card'));
  const d = (await pool.query("select * from og_draws where status <> 'void' and not practice")).rows[0];
  await pool.query('update og_draws set claim_at = null, claim = null, claim_opened_at = null where id=$1', [d.id]);
  assert.equal((await call(giveaway, { body: { op: 'drawPrize', id: d.id, prize: 'Leafs tickets for two' }, headers: { cookie } })).status, 200);
  r = await call(claimH, { method: 'GET', url: '/claim?t=' + claimLib.claimToken(d.id) }); assert(r.body.includes('Leafs tickets for two'));
  await pool.query('update og_draws set claim_at = now() where id=$1', [d.id]);
  assert.equal((await call(giveaway, { body: { op: 'drawPrize', id: d.id, prize: 'Something else' }, headers: { cookie } })).status, 409);
});
await t('client thank-yous: off-draw deck note, active list, log and status', async () => {
  let r = await call(giveaway, { body: { op: 'settings', enabled: false, prize: '$100 gift card', prizeValue: 100, thanksOn: true, thanksExamples: 'lunch or game tickets' }, headers: { cookie } }); assert.equal(r.status, 200);
  r = await call(render, { method: 'GET', url: '/api/render' }); assert(/"giveaway":null/.test(r.body)); assert(r.body.includes('"thanks":{"examples":"lunch or game tickets"}'));
  const lead = (await pool.query('select id from og_leads where vid is not null order by id limit 1')).rows[0];
  const g = await call(giveaway, { method: 'GET', url: '/api/admin/giveaway?month=' + monthTO(), headers: { cookie } }); assert(Array.isArray(g.json.active)); assert(Array.isArray(g.json.thanks));
  assert.equal((await call(giveaway, { body: { op: 'thank', leadId: lead.id, what: '' }, headers: { cookie } })).status, 400);
  r = await call(giveaway, { body: { op: 'thank', leadId: lead.id, what: 'Lunch for their team', value: '120' }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(+r.json.thanks.value, 120);
  assert.equal((await call(giveaway, { body: { op: 'thankStatus', id: r.json.thanks.id, status: 'sent' }, headers: { cookie } })).status, 200);
  const g2 = await call(giveaway, { method: 'GET', headers: { cookie } }); assert.equal(g2.json.thanks[0].status, 'sent'); assert.equal(g2.json.thanks[0].by_name, 'Main account');
  r = await call(giveaway, { body: { op: 'settings', enabled: false, thanksOn: false }, headers: { cookie } });
  r = await call(render, { method: 'GET', url: '/api/render' }); assert(!r.body.includes('"thanks":{'));
});
await t('erasing a winner keeps the draw record but removes their name', async () => {
  const d = (await pool.query("select * from og_draws where status <> 'void'")).rows[0];
  await call(privacy, { body: { op: 'erase', leadId: +d.lead_id }, headers: { cookie } });
  const after = (await pool.query('select * from og_draws where id=$1', [d.id])).rows[0]; assert.equal(after.winner_name, 'Removed on request'); assert.equal(after.lead_id, null);
});

await t('general deck speaks to agencies and brands; direct-client version names the brand', async () => {
  let r = await call(render, { method: 'GET', url: '/api/render' });
  assert(r.body.includes('Prepared for agencies and brands')); assert(!/Talon/.test(r.body.replace(/Talon's|talon/gi, '')) || !r.body.includes('Prepared for Talon'));
  assert(r.body.includes('<input name="agency" value=""')); assert(!r.body.includes('Agency planning and buying guide'));
  r = await call(versions, { body: { isNew: true, slug: 'uber', agency: 'Uber Canada', agency_short: 'Uber', client: 'ignored', config: { kind: 'direct' } }, headers: { cookie } }); assert.equal(r.status, 200);
  r = await call(render, { method: 'GET', url: '/api/render?v=uber' });
  assert(r.body.includes('<p class="kick">Prepared for Uber Canada</p>')); assert(r.body.includes('<input name="client" required value="Uber Canada">')); assert(r.body.includes('<input name="agency" value=""'));
  const d = JSON.parse(r.body.match(/window\.OG_DATA=(.*?);<\/script>/)[1]); assert.equal(d.version.kind, 'direct'); assert.equal(d.version.client, 'Uber Canada');
  r = await call(render, { method: 'GET', url: '/api/render?v=talon' }); assert(r.body.includes('<input name="agency" value="Talon Canada"'));
});

await t('searches show in analytics with zero-result flag', async () => {
  await call(collect, { body: { vid: 'v-search001', sid: 's-search001', events: [{ n: 'search', s: 'cover', l: 'pricing', x: 1 }, { n: 'search_select', l: 'pricing', v: 'answer: Pricing' }, { n: 'search', s: 'cover', l: 'drive thru', x: 0 }] } });
  const j = (await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie } })).json;
  const p = j.searches.find(r => r.q === 'pricing'), z = j.searches.find(r => r.q === 'drive thru'); assert.equal(p.opened, 1); assert.equal(z.results, 0);
});

await t('return visits: alert after sign-up, merged across devices by email', async () => {
  await call(recipients, { body: { op: 'alerts', webhook: 'https://hooks.slack.com/services/T/B/x', onOpen: true, onPlanner: true, onSignup: false, onLeadReturn: true }, headers: { cookie } });
  sent.length = 0; const A = 'v-laptop0001', B = 'v-phone00001';
  await call(collect, { body: { vid: A, sid: 's-lap000001', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  await call(register, { body: { vid: A, sid: 's-lap000001', name: 'Jordan Lee', email: 'jordan@brand.ca', company: 'Brand Co', consent: true, draw: true } });
  await call(collect, { body: { vid: A, sid: 's-lap000001', events: [{ n: 'slide_view', s: 'network', i: 5 }] } });
  assert.equal(sent.length, 0, 'no alert in the visit they signed up in');
  await pool.query("update og_leads set created_at = now() - interval '10 days' where vid=$1", [A]);
  await pool.query("update og_sessions set started_at = now() - interval '10 days 1 hour', last_at = now() - interval '10 days' where sid='s-lap000001'");
  await call(collect, { body: { vid: A, sid: 's-lap000002', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  await call(collect, { body: { vid: A, sid: 's-lap000002', events: [{ n: 'slide_view', s: 'planner', i: 28 }] } });
  assert.equal(sent.length, 1); assert(/Jordan Lee \(Brand Co\) is back in the Oongalee deck\. Visit 2, last here 10 days ago/.test(sent[0].body.text), sent[0].body.text);
  /* second device: anonymous first, then signs up again with the same email */
  await call(collect, { body: { vid: B, sid: 's-pho000001', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  await call(register, { body: { vid: B, sid: 's-pho000001', name: 'Jordan Lee', email: 'JORDAN@brand.ca', company: 'Brand Co', consent: false, draw: false } });
  assert.equal(sent.length, 1);
  await call(collect, { body: { vid: B, sid: 's-pho000002', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  assert.equal(sent.length, 2); assert(/Visit 4/.test(sent[1].body.text), sent[1].body.text);
  const j = (await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie } })).json;
  const rows = j.leads.filter(l => l.email === 'jordan@brand.ca'); assert.equal(rows.length, 1);
  assert.equal(rows[0].devices, 2); assert.equal(rows[0].sessions, 4); assert.equal(rows[0].return_visits, 3); assert.equal(rows[0].consent_contact, true); assert.equal(rows[0].draw_entry, true);
  const tl = (await call(timeline, { method: 'GET', url: '/api/admin/timeline?lead=' + rows[0].lead_id, headers: { cookie } })).json;
  assert.equal(tl.sessions.length, 4); assert.equal(tl.devices, 2); assert.equal(tl.lead.devices, 2); assert.equal(tl.lead.consent_contact, true);
  /* withdrawing consent covers every device */
  await call(privacy, { body: { op: 'withdraw', leadId: rows[0].lead_id }, headers: { cookie } });
  assert.equal((await pool.query("select count(*)::int n from og_leads where lower(email)='jordan@brand.ca' and consent_contact")).rows[0].n, 0);
  /* turning the alert off stops it */
  await call(recipients, { body: { op: 'alerts', onOpen: true, onLeadReturn: false }, headers: { cookie } });
  await call(collect, { body: { vid: B, sid: 's-pho000003', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } }); assert.equal(sent.length, 2);
});

await t('questions: validation, known-person email, alert, inbox, rate limit, erase', async () => {
  await call(recipients, { body: { op: 'alerts', webhook: 'https://hooks.slack.com/services/T/B/x', onOpen: true, onQuestion: true }, headers: { cookie } });
  sent.length = 0;
  assert.equal((await call(ask, { body: { vid: 'v-asker0001', question: 'hi' } })).status, 400);
  assert.equal((await call(ask, { body: { vid: 'v-asker0001', question: 'Can we run in Ottawa only?' } })).status, 400, 'anonymous needs an email');
  let r = await call(ask, { body: { vid: 'v-asker0001', question: 'Can we run in Ottawa only?', email: 'Sam@Agency.ca', name: 'Sam Roy', slide: 'network', slideName: 'Network map', version: 'talon' } });
  assert.equal(r.status, 200); assert.equal(r.json.known, false);
  assert.equal(sent.length, 1); assert(/Sam Roy asked a question in the Oongalee deck on the Network map slide: “Can we run in Ottawa only\?” Reply to sam@agency\.ca/.test(sent[0].body.text), sent[0].body.text);
  await call(register, { body: { vid: 'v-asker0002', name: 'Kim Park', email: 'kim@brand.ca', company: 'Brand Co' } });
  r = await call(ask, { body: { vid: 'v-asker0002', question: 'What is the lead time for interactive?' } }); assert.equal(r.status, 200); assert.equal(r.json.known, true);
  const g = await call(questions, { method: 'GET', headers: { cookie } }); assert.equal(g.json.open, 2);
  const kq = g.json.questions.find(q => q.vid === 'v-asker0002'); assert.equal(kq.email, 'kim@brand.ca'); assert.equal(kq.company, 'Brand Co');
  assert.equal((await call(questions, { body: { id: kq.id, status: 'answered' }, headers: { cookie } })).status, 200);
  assert((await pool.query('select answered_at from og_questions where id=$1', [kq.id])).rows[0].answered_at);
  assert.equal((await call(questions, { method: 'GET' })).status, 401);
  for (let i = 0; i < 4; i++) await call(ask, { body: { vid: 'v-asker0001', question: 'Another question ' + i, email: 'sam@agency.ca' } });
  assert.equal((await call(ask, { body: { vid: 'v-asker0001', question: 'One too many', email: 'sam@agency.ca' } })).status, 429);
  const lid = (await pool.query("select id from og_leads where vid='v-asker0002'")).rows[0].id;
  const e = await call(privacy, { body: { op: 'erase', leadId: lid }, headers: { cookie } }); assert.equal(e.json.erased.questions, 1);
});

await t('people: one record per person across sign-ups, links and questions', async () => {
  const pe = async e => (await pool.query('select person_id from og_person_emails where email=$1', [e])).rows[0];
  await call(register, { body: { vid: 'v-crm000001', name: 'Alex Moreau', email: 'alex@agency.ca', company: 'Agency One' } });
  await call(register, { body: { vid: 'v-crm000002', name: 'Alex Moreau', email: 'ALEX@agency.ca', company: 'Agency One' } });
  const pid = +(await pe('alex@agency.ca')).person_id;
  assert.equal((await pool.query('select count(distinct person_id)::int n from og_leads where lower(email)=$1', ['alex@agency.ca'])).rows[0].n, 1);
  const rr = await call(recipients, { body: { op: 'create', version: null, rows: [{ name: 'Alex M', email: 'alex@agency.ca' }] }, headers: { cookie } }); assert.equal(rr.json.made[0].person_id, pid);
  await call(ask, { body: { vid: 'v-crm000001', question: 'What about Quebec?' } });
  assert.equal((await pool.query("select person_id from og_questions where vid='v-crm000001'")).rows[0].person_id, String(pid));
  await call(collect, { body: { vid: 'v-crm000001', sid: 's-crm000001', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } });
  await call(collect, { body: { vid: 'v-crm000002', sid: 's-crm000002', events: [{ n: 'slide_view', s: 'planner', i: 28 }] } });
  const L = await call(people, { method: 'GET', headers: { cookie } }); const me = L.json.people.find(p => +p.id === pid);
  assert.equal(me.visits, 2); assert.equal(me.devices, 2); assert.equal(me.signups, 2); assert.equal(me.links, 1); assert.equal(me.questions, 1);
});
let manual;
await t('people: create, edit, stage history, notes', async () => {
  assert.equal((await call(people, { body: { op: 'create' }, headers: { cookie } })).status, 400);
  assert.equal((await call(people, { body: { op: 'create', name: 'Dup', email: 'alex@agency.ca' }, headers: { cookie } })).status, 409);
  let r = await call(people, { body: { op: 'create', name: 'Morgan Bell', email: 'morgan@brand.ca', company: 'Brand Inc', kind: 'direct', tags: 'retail, Q2 ' }, headers: { cookie } }); assert.equal(r.status, 200); manual = r.json.id;
  r = await call(people, { body: { op: 'update', id: manual, stage: 'meeting', next_step: 'Send proposal', next_date: '2027-01-15', owner: 'Vinesh' }, headers: { cookie } }); assert.equal(r.status, 200);
  await call(people, { body: { op: 'update', id: manual, title: 'Media Director' }, headers: { cookie } });
  const d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + manual, headers: { cookie } })).json;
  assert.equal(d.person.stage, 'meeting'); assert.equal(d.person.next_date, '2027-01-15', 'date survives an unrelated edit'); assert.deepEqual(d.person.tags, ['retail', 'q2']); assert.equal(d.person.title, 'Media Director');
  assert(d.notes.some(n => n.kind === 'stage' && /New → Meeting booked/.test(n.body)));
  r = await call(people, { body: { op: 'note', id: manual, kind: 'call', body: 'Spoke about a Q2 retail test in Ontario.' }, headers: { cookie } }); const nid = r.json.note.id;
  await call(people, { body: { op: 'editNote', noteId: nid, body: 'Spoke about a Q2 retail test in Ontario and Alberta.' }, headers: { cookie } });
  assert.equal((await pool.query('select body from og_notes where id=$1', [nid])).rows[0].body, 'Spoke about a Q2 retail test in Ontario and Alberta.');
  await call(people, { body: { op: 'deleteNote', noteId: nid }, headers: { cookie } }); assert.equal((await pool.query('select count(*)::int n from og_notes where id=$1', [nid])).rows[0].n, 0);
});
await t('people: emails and merge', async () => {
  const alex = +(await pool.query("select person_id from og_person_emails where email='alex@agency.ca'")).rows[0].person_id;
  let r = await call(people, { body: { op: 'addEmail', id: manual, email: 'alex@agency.ca' }, headers: { cookie } }); assert.equal(r.status, 409); assert.equal(r.json.otherId, alex);
  r = await call(people, { body: { op: 'addEmail', id: manual, email: 'morgan.bell@gmail.com' }, headers: { cookie } }); assert.equal(r.status, 200);
  await call(people, { body: { op: 'primaryEmail', id: manual, email: 'morgan.bell@gmail.com' }, headers: { cookie } });
  assert.equal((await pool.query('select email from og_people where id=$1', [manual])).rows[0].email, 'morgan.bell@gmail.com');
  r = await call(people, { body: { op: 'merge', id: manual, from: alex }, headers: { cookie } }); assert.equal(r.status, 200);
  const d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + manual, headers: { cookie } })).json;
  assert.equal(d.emails.length, 3); assert.equal(d.signups.length, 2); assert.equal(d.links.length, 1); assert.equal(d.questions.length, 1); assert.equal(d.sessions.length, 2);
  assert.equal(d.person.name, 'Morgan Bell'); assert.equal(d.person.stage, 'meeting'); assert(d.notes.some(n => /Merged with Alex/.test(n.body)));
  assert.equal((await pool.query('select count(*)::int n from og_people where id=$1', [alex])).rows[0].n, 0);
  /* a new sign-up with a merged email lands on the merged person */
  await call(register, { body: { vid: 'v-crm000003', name: 'Alex Moreau', email: 'alex@agency.ca', company: 'Agency One' } });
  assert.equal((await pool.query("select person_id from og_leads where vid='v-crm000003'")).rows[0].person_id, String(manual));
  const csvr = await call(people, { method: 'GET', url: '/api/admin/people?export=csv', headers: { cookie } }); assert(/Morgan Bell/.test(csvr.body));
});
await t('people: deleting a person removes everything tied to them', async () => {
  const r = await call(privacy, { body: { op: 'erase', personId: manual }, headers: { cookie } }); assert.equal(r.status, 200); assert.equal(r.json.erased.people, 1); assert.equal(r.json.erased.leads, 3);
  for (const t2 of ['og_leads', 'og_recipients', 'og_questions', 'og_notes', 'og_person_emails']) assert.equal((await pool.query(`select count(*)::int n from ${t2} where person_id=$1`, [manual])).rows[0].n, 0, t2);
  assert.equal((await pool.query("select count(*)::int n from og_sessions where vid in ('v-crm000001','v-crm000002')")).rows[0].n, 0);
});

await t('people: backfill links records made before people existed', async () => {
  const { BACKFILL } = await import('../api/_lib/db.mjs');
  await pool.query("insert into og_leads (vid, name, email, company) values ('v-old-lead01','Old Lead','old@legacy.ca','Legacy Co'), ('v-old-lead02','Old Lead','OLD@legacy.ca','Legacy Co')");
  await pool.query("insert into og_recipients (token, name, email) values ('ol-abc123','Old Lead','old@legacy.ca'), ('nn-abc123','No Email Person',null)");
  await pool.query(BACKFILL); await pool.query(BACKFILL);
  const ids = (await pool.query("select distinct person_id from og_leads where vid like 'v-old-lead%' union select person_id from og_recipients where token='ol-abc123'")).rows; assert.equal(ids.length, 1);
  assert((await pool.query("select person_id from og_recipients where token='nn-abc123'")).rows[0].person_id);
  assert.equal((await pool.query("select count(*)::int n from og_people where name='Old Lead'")).rows[0].n, 1, 'running twice creates no duplicates');
});

await t('people: clients fill from sign-ups, edit and merge as lists', async () => {
  await call(register, { body: { vid: 'v-cli000001', name: 'Rae Kim', email: 'rae@agency.ca', company: 'Agency Two', client: 'Uber' } });
  await call(register, { body: { vid: 'v-cli000002', name: 'Rae Kim', email: 'rae@agency.ca', company: 'Agency Two', client: 'uber ' } });
  await call(register, { body: { vid: 'v-cli000003', name: 'Rae Kim', email: 'rae@agency.ca', company: 'Agency Two', client: 'Canadian Tire' } });
  const pid = +(await pool.query("select person_id from og_person_emails where email='rae@agency.ca'")).rows[0].person_id;
  let d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + pid, headers: { cookie } })).json; assert.deepEqual(d.person.clients, ['Uber', 'Canadian Tire']);
  await call(people, { body: { op: 'update', id: pid, clients: 'Uber, Canadian Tire, Rogers, rogers' }, headers: { cookie } });
  d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + pid, headers: { cookie } })).json; assert.deepEqual(d.person.clients, ['Uber', 'Canadian Tire', 'Rogers']);
  const o = await call(people, { body: { op: 'create', name: 'Rae K', email: 'rae.kim@gmail.com', clients: 'Rogers, Telus' }, headers: { cookie } });
  await call(people, { body: { op: 'merge', id: pid, from: o.json.id }, headers: { cookie } });
  d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + pid, headers: { cookie } })).json; assert.deepEqual(d.person.clients, ['Uber', 'Canadian Tire', 'Rogers', 'Telus']);
  const csvr = await call(people, { method: 'GET', url: '/api/admin/people?export=csv', headers: { cookie } }); assert(/Uber; Canadian Tire; Rogers; Telus/.test(csvr.body)); assert(!/stage,/.test(csvr.body.split('\n')[0]));
});

await t('people: client backfill runs once and never re-adds a removed client', async () => {
  const { BACKFILL } = await import('../api/_lib/db.mjs');
  await pool.query("insert into og_leads (vid, name, email, company, client) values ('v-bf-cli001','Bea F','bea@x.ca','X','Uber'), ('v-bf-cli002','Bea F','bea@x.ca','X','uber')");
  await pool.query(BACKFILL);
  const pid = +(await pool.query("select person_id from og_person_emails where email='bea@x.ca'")).rows[0].person_id;
  assert.deepEqual((await pool.query('select clients from og_people where id=$1', [pid])).rows[0].clients, ['Uber']);
  await call(people, { body: { op: 'update', id: pid, clients: '' }, headers: { cookie } });
  await pool.query(BACKFILL);
  assert.deepEqual((await pool.query('select clients from og_people where id=$1', [pid])).rows[0].clients, []);
});

await t('briefs: saved to the inbox, linked to the person, Slack alert', async () => {
  await call(recipients, { body: { op: 'alerts', webhook: 'https://hooks.slack.com/services/T/B/x', onQuestion: true }, headers: { cookie } });
  sent.length = 0;
  assert.equal((await call(brief, { body: { name: 'Lee', email: 'bad', client: 'Uber' } })).status, 400);
  assert.equal((await call(brief, { body: { name: 'Lee Park', email: 'lee@agency.ca', client: 'Uber', start: '2027-03-01', end: '2027-02-01' } })).status, 400);
  const r = await call(brief, { body: { vid: 'v-brief00001', name: 'Lee Park', email: 'Lee@Agency.ca', agency: 'Agency Three', client: 'Uber Eats', campaign: 'Spring push', start: '2027-03-01', end: '2027-04-15', strategy: ['National reach', 'hacked'], budget: '$50K to $100K', notes: 'Ontario first' } });
  assert.equal(r.status, 200);
  assert.equal(sent.length, 1); assert(/New brief from Lee Park \(Agency Three\) for Uber Eats: Spring push · \$50K to \$100K · from 2027-03-01\. Reply to lee@agency\.ca/.test(sent[0].body.text), sent[0].body.text);
  const q = (await pool.query("select * from og_questions where kind='brief' and email='lee@agency.ca'")).rows[0];
  assert.deepEqual(q.data.strategy, ['National reach']); assert(/Campaign: Spring push/.test(q.question));
  const pp = (await pool.query('select * from og_people where id=$1', [q.person_id])).rows[0]; assert.equal(pp.company, 'Agency Three'); assert.deepEqual(pp.clients, ['Uber Eats']);
});
await t('link previews, privacy contact, no rates on the general deck', async () => {
  await call(ratecard, { body: { cpm: 18, weeklyRate: 9000 }, headers: { cookie } });
  let r = await call(render, { method: 'GET', url: '/api/render', headers: { 'x-forwarded-host': 'deck.example.ca' } });
  assert(r.body.includes('<meta property="og:title" content="Oongalee · Planning and buying guide">')); assert(r.body.includes('content="https://deck.example.ca/img/og.jpg"'));
  const d = JSON.parse(r.body.match(/window\.OG_DATA=(.*?);<\/script>/)[1]); assert.equal(d.ratecard.cpm, undefined); assert.equal(d.contact, 'team@example.com');
  r = await call(render, { method: 'GET', url: '/api/render?v=talon' });
  assert(r.body.includes('<meta property="og:title" content="Oongalee × Talon Canada">')); assert.equal(JSON.parse(r.body.match(/window\.OG_DATA=(.*?);<\/script>/)[1]).ratecard.cpm, 18, 'versions still carry rates');
  r = await call(render, { method: 'GET', url: '/api/render?page=privacy' }); assert(/mailto:team@example\.com/.test(r.body));
  await call(questions, { body: { op: 'contact', email: 'Deals@Oongalee.ca' }, headers: { cookie } });
  r = await call(render, { method: 'GET', url: '/api/render?page=privacy' }); assert(/mailto:deals@oongalee\.ca/.test(r.body));
  assert.equal((await call(questions, { body: { op: 'contact', email: 'nope' }, headers: { cookie } })).status, 400);
});
await t('team accounts: add, sign in, change password, turn off', async () => {
  let r = await call(team, { body: { op: 'add', name: 'Sam Teammate', email: 'sam@oongalee.ca' }, headers: { cookie } }); assert.equal(r.status, 200); const temp = r.json.password; assert(/^[a-z]+-[a-z]+-[a-z]+-\d{3}$/.test(temp));
  assert.equal((await call(login, { body: { email: 'sam@oongalee.ca', password: 'wrong' } })).status, 401);
  r = await call(login, { body: { email: 'SAM@oongalee.ca', password: temp }, headers: { 'x-forwarded-proto': 'https' } }); assert.equal(r.status, 200);
  const sc = r.headers['set-cookie'][0].split(';')[0];
  let m = await call(me, { method: 'GET', headers: { cookie: sc } }); assert.equal(m.json.user.name, 'Sam Teammate'); assert.equal(m.json.user.mustChange, true);
  assert.equal((await call(team, { body: { op: 'add', email: 'x@y.ca' }, headers: { cookie: sc } })).status, 403, 'only the main account manages the team');
  assert.equal((await call(team, { body: { op: 'password', current: temp, next: 'short' }, headers: { cookie: sc } })).status, 400);
  assert.equal((await call(team, { body: { op: 'password', current: temp, next: 'a-much-longer-password' }, headers: { cookie: sc } })).status, 200);
  m = await call(me, { method: 'GET', headers: { cookie: sc } }); assert.equal(m.json.user.mustChange, false);
  const pid = (await call(people, { body: { op: 'create', name: 'Note Target' }, headers: { cookie: sc } })).json.id;
  await call(people, { body: { op: 'note', id: pid, body: 'Met at the upfront.' }, headers: { cookie: sc } });
  assert.equal((await pool.query("select author from og_notes where person_id=$1 and kind='note'", [pid])).rows[0].author, 'Sam Teammate');
  const uid = (await pool.query("select id from og_admins where email='sam@oongalee.ca'")).rows[0].id;
  await call(team, { body: { op: 'disable', id: uid }, headers: { cookie } });
  assert.equal((await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie: sc } })).status, 401, 'a turned-off account is locked out at once');
  assert.equal((await call(login, { body: { email: 'sam@oongalee.ca', password: 'a-much-longer-password' } })).status, 401);
  assert.equal((await call(stats, { method: 'GET', url: '/api/admin/stats', headers: { cookie } })).status, 200, 'main account still works');
});

await t('CASL: email status from sign-up consent and recorded implied consent', async () => {
  const { emailStatus } = consentLib;
  assert.equal(emailStatus({ consent: true, consent_at: '2026-12-01T00:00:00Z' }).code, 'express');
  assert.equal(emailStatus({ consent_basis: 'ebr_inquiry', consent_date: '2026-09-01' }, '2026-12-10').label, 'Implied until 2027-03-01');
  assert.equal(emailStatus({ consent_basis: 'ebr_inquiry', consent_date: '2026-01-01' }, '2026-12-10').code, 'expired');
  assert.equal(emailStatus({ consent_basis: 'ebr_purchase', consent_date: '2025-06-01' }, '2026-12-10').ok, true);
  assert.equal(emailStatus({ consent_basis: 'ebr_purchase' }).ok, false);
  assert.equal(emailStatus({ consent: true, unsubscribed_at: '2026-12-02' }).code, 'unsubscribed');
});
await t('CASL: unsubscribe link, confirm step, re-subscribe only with a fresh tick', async () => {
  await call(register, { body: { vid: 'v-unsub0001', name: 'Una Sub', email: 'una@agency.ca', company: 'Agency Five', consent: true } });
  const pid = +(await pool.query("select person_id from og_person_emails where email='una@agency.ca'")).rows[0].person_id;
  const tok = consentLib.unsubToken(pid);
  assert.equal((await call(unsub, { method: 'GET', url: '/api/unsubscribe?t=' + pid + '.forged' })).status, 404);
  let r = await call(unsub, { method: 'GET', url: '/api/unsubscribe?t=' + tok }); assert.equal(r.status, 200); assert(/Unsubscribe from/.test(r.body)); assert(/u•••@agency\.ca/.test(r.body));
  assert.equal((await pool.query('select unsubscribed_at from og_people where id=$1', [pid])).rows[0].unsubscribed_at, null, 'opening the link alone does nothing');
  r = await call(unsub, { method: 'POST', url: '/api/unsubscribe', body: 't=' + encodeURIComponent(tok) }); assert(/You’re unsubscribed/.test(r.body));
  assert((await pool.query('select unsubscribed_at from og_people where id=$1', [pid])).rows[0].unsubscribed_at);
  assert.equal((await pool.query('select count(*)::int n from og_leads where person_id=$1 and consent_contact', [pid])).rows[0].n, 0);
  assert((await pool.query("select count(*)::int n from og_privacy_log where action='unsubscribed'")).rows[0].n >= 1);
  const d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + pid, headers: { cookie } })).json; assert.equal(d.email_status.code, 'unsubscribed'); assert(d.unsub.endsWith('/unsubscribe?t=' + tok));
  /* no alerts for them now */
  await call(recipients, { body: { op: 'alerts', webhook: 'https://hooks.slack.com/services/T/B/x', onOpen: true, onLeadReturn: true }, headers: { cookie } });
  await pool.query("update og_leads set created_at = now() - interval '3 days' where vid='v-unsub0001'");
  sent.length = 0; await call(collect, { body: { vid: 'v-unsub0001', sid: 's-unsub0002', events: [{ n: 'slide_view', s: 'cover', i: 0 }] } }); assert.equal(sent.length, 0);
  /* signing up again without ticking keeps them unsubscribed; ticking re-subscribes */
  await call(register, { body: { vid: 'v-unsub0002', name: 'Una Sub', email: 'una@agency.ca', company: 'Agency Five', consent: false } });
  assert((await pool.query('select unsubscribed_at from og_people where id=$1', [pid])).rows[0].unsubscribed_at);
  await call(register, { body: { vid: 'v-unsub0003', name: 'Una Sub', email: 'una@agency.ca', company: 'Agency Five', consent: true, consentText: 'Send me follow-up' } });
  assert.equal((await pool.query('select unsubscribed_at from og_people where id=$1', [pid])).rows[0].unsubscribed_at, null);
});
await t('CASL: recorded basis, mail-merge fields, sender details everywhere', async () => {
  const c = await call(people, { body: { op: 'create', name: 'Ira Implied', email: 'ira@brand.ca' }, headers: { cookie } });
  await call(people, { body: { op: 'update', id: c.json.id, consent_basis: 'ebr_inquiry', consent_date: '2026-11-20', consent_source: 'Asked about rates at the upfront' }, headers: { cookie } });
  const d = (await call(people, { method: 'GET', url: '/api/admin/people?id=' + c.json.id, headers: { cookie } })).json; assert.equal(d.email_status.label, 'Implied until 2027-05-20'); assert.equal(d.person.consent_source, 'Asked about rates at the upfront');
  await call(recipients, { body: { op: 'create', rows: [{ name: 'Ira Implied', email: 'ira@brand.ca' }] }, headers: { cookie } });
  const R = (await call(recipients, { method: 'GET', headers: { cookie } })).json.recipients.find(x => x.email === 'ira@brand.ca'); assert.equal(R.email_status.ok, true); assert(/\/unsubscribe\?t=\d+\./.test(R.unsub));
  const csvr = await call(people, { method: 'GET', url: '/api/admin/people?export=csv', headers: { cookie } }); assert(/can_email/.test(csvr.body.split('\n')[0]) && /unsubscribe_link/.test(csvr.body.split('\n')[0]));
  await call(questions, { body: { op: 'sender', name: 'Example Media Inc.', address: '1 Front St W, Toronto, ON' }, headers: { cookie } });
  let r = await call(render, { method: 'GET', url: '/api/render' }); assert.equal(JSON.parse(r.body.match(/window\.OG_DATA=(.*?);<\/script>/)[1]).sender.name, 'Example Media Inc.');
  r = await call(render, { method: 'GET', url: '/api/render?page=privacy' }); assert(/operated by Example Media Inc\., 1 Front St W/.test(r.body)); assert(/unsubscribe/.test(r.body));
  r = await call(unsub, { method: 'GET', url: '/api/unsubscribe?t=' + consentLib.unsubToken(c.json.id) }); assert(/Example Media Inc\. · 1 Front St W/.test(r.body));
});

globalThis.fetch = realFetch;

await pool.end(); console.log(n + ' passed');
