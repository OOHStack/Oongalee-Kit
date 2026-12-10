/* Tracked recipient links and the chat alerts that go with them. */
import crypto from 'node:crypto';
import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin, str } from '../_lib/http.mjs';
import { getSetting, setSetting } from '../_lib/settings.mjs';
import { validWebhook, maskWebhook, postAlert, siteUrl } from '../_lib/alerts.mjs';
import { linkPerson } from '../_lib/person.mjs';
import { emailStatus, unsubLink } from '../_lib/consent.mjs';
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i, TOKEN = /^[a-z0-9_-]{3,60}$/;
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
function token(name) {
  const ini = String(name || '').normalize('NFKD').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3) || 'x';
  const b = crypto.randomBytes(6); let r = ''; for (const x of b) r += ABC[x % ABC.length];
  return ini + '-' + r;
}
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') {
    const rows = (await pool.query(`select r.*, pp.unsubscribed_at, pp.consent_basis, pp.consent_date,
        (select bool_or(consent_contact) from og_leads l where l.person_id = r.person_id) consent, (select max(consent_at) from og_leads l where l.person_id = r.person_id and consent_contact) consent_at,
        coalesce(x.sessions,0)::int sessions, coalesce(x.total_ms,0)::float total_ms, x.first_open, x.last_open, coalesce(x.max_index,0)::int max_index,
        coalesce(x.devices,0)::int devices, coalesce(p.planner,0)::int planner, coalesce(p.slides,0)::int slides
      from og_recipients r left join og_people pp on pp.id = r.person_id
      left join (select ref, count(*) sessions, sum(duration_ms) total_ms, min(started_at) first_open, max(last_at) last_open, max(max_index) max_index, count(distinct vid) devices
        from og_sessions where not internal and ref is not null group by ref) x on x.ref = r.token
      left join (select s.ref, count(*) filter (where e.name like 'planner_%') planner, count(distinct e.slide) filter (where e.name='slide_view') slides
        from og_events e join og_sessions s on s.sid = e.sid where not s.internal and s.ref is not null group by s.ref) p on p.ref = r.token
      order by x.last_open desc nulls last, r.created_at desc limit 2000`)).rows;
    const a = await getSetting(pool, 'alerts', null) || {};
    rows.forEach(r => { r.email_status = emailStatus(r); r.unsub = r.person_id ? unsubLink(siteUrl(req), r.person_id) : ''; });
    return send(res, 200, { ok: true, recipients: rows, alerts: { set: !!a.webhook, webhook: a.webhook ? maskWebhook(a.webhook) : null, enabled: a.enabled !== false, onOpen: a.onOpen !== false, onPlanner: a.onPlanner !== false, onSignup: !!a.onSignup, onLeadReturn: a.onLeadReturn !== false, onQuestion: a.onQuestion !== false } });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 512 * 1024); } catch { return send(res, 400, { ok: false }); }
  const version = b.version ? String(b.version).toLowerCase() : null;
  if (version && !(await pool.query('select 1 from og_versions where slug=$1', [version])).rowCount) return send(res, 400, { ok: false, error: 'That version does not exist.' });
  if (b.op === 'create') {
    const list = (Array.isArray(b.rows) ? b.rows : []).slice(0, 1000), made = [], skipped = [];
    for (const [i, x] of list.entries()) {
      const name = str(x.name, 80), email = str(x.email, 160), company = str(x.company, 120);
      if (!name) { skipped.push({ line: i + 1, reason: 'no name' }); continue; }
      if (email && !EMAIL.test(email)) { skipped.push({ line: i + 1, reason: 'email looks wrong' }); continue; }
      if (email && (await pool.query('select 1 from og_recipients r join og_person_emails e on e.person_id = r.person_id where e.email=lower($1) and coalesce(r.version,\'\')=$2', [email, version || ''])).rowCount) { skipped.push({ line: i + 1, reason: 'already has a link for this version' }); continue; }
      let t, tries = 0;
      do { t = token(name); tries++; } while (tries < 5 && (await pool.query('select 1 from og_recipients where token=$1', [t])).rowCount);
      const pid = b.personId ? +b.personId : await linkPerson(pool, { email, name, company });
      await pool.query('insert into og_recipients (token, name, email, company, version, person_id) values ($1,$2,$3,$4,$5,$6)', [t, name, email ? email.toLowerCase() : null, company, version, pid]);
      made.push({ token: t, name, email, company, version, person_id: pid });
    }
    return send(res, 200, { ok: true, made, skipped });
  }
  if (b.op === 'update') {
    if (!TOKEN.test(b.token || '')) return send(res, 400, { ok: false });
    const email = str(b.email, 160);
    if (email && !EMAIL.test(email)) return send(res, 400, { ok: false, error: 'That email looks wrong.' });
    const pid = email ? await linkPerson(pool, { email, name: str(b.name, 80), company: str(b.company, 120) }) : null;
    await pool.query('update og_recipients set name=$2, email=$3, company=$4, version=$5, notes=$6, person_id=coalesce($7, person_id), updated_at=now() where token=$1', [b.token, str(b.name, 80), email ? email.toLowerCase() : null, str(b.company, 120), version, str(b.notes, 500), pid]);
    return send(res, 200, { ok: true });
  }
  if (b.op === 'alerts') {
    const cur = await getSetting(pool, 'alerts', null) || {};
    let webhook = cur.webhook || null;
    if (b.webhook === '') webhook = null;
    else if (b.webhook) { if (!validWebhook(String(b.webhook).trim())) return send(res, 400, { ok: false, error: 'Paste the full https:// webhook address from Slack or your chat app.' }); webhook = String(b.webhook).trim().slice(0, 500); }
    await setSetting(pool, 'alerts', { webhook, enabled: b.enabled !== false, onOpen: !!b.onOpen, onPlanner: !!b.onPlanner, onSignup: !!b.onSignup, onLeadReturn: !!b.onLeadReturn, onQuestion: !!b.onQuestion });
    return send(res, 200, { ok: true });
  }
  if (b.op === 'test') {
    const a = await getSetting(pool, 'alerts', null);
    if (!a || !a.webhook) return send(res, 400, { ok: false, error: 'Save a webhook address first.' });
    const r = await postAlert(a.webhook, `Test from the Oongalee deck admin. Recipient alerts will arrive here. ${siteUrl(req)}/admin`);
    return send(res, r.ok ? 200 : 502, r.ok ? { ok: true } : { ok: false, error: 'The chat app did not accept it (' + (r.status || r.error) + '). Check the webhook address.' });
  }
  return send(res, 400, { ok: false });
}
