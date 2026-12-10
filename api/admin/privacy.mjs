/* Privacy tools: delete a person's data, withdraw contact consent, consent and deletion log, retention purge. */
import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin, safeEqual } from '../_lib/http.mjs';
import { erasePerson, logPrivacy, hashEmail } from '../_lib/erase.mjs';
const csv = rows => {
  if (!rows.length) return 'no records\n';
  const cols = Object.keys(rows[0]);
  const cell = v => { if (v == null) return ''; let s = v instanceof Date ? v.toISOString() : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
};
const RETAIN_MONTHS = 24;
async function purge(pool) {
  const cut = `now() - interval '${RETAIN_MONTHS} months'`;
  const ev = (await pool.query(`delete from og_events where ts < ${cut}`)).rowCount;
  const ss = (await pool.query(`delete from og_sessions where last_at < ${cut}`)).rowCount;
  const vi = (await pool.query(`delete from og_visitors v where last_seen < ${cut} and not exists (select 1 from og_sessions s where s.vid=v.vid) and not exists (select 1 from og_leads l where l.vid=v.vid)`)).rowCount;
  if (ev || ss || vi) await logPrivacy(pool, 'retention_purge', null, JSON.stringify({ events: ev, sessions: ss, devices: vi, months: RETAIN_MONTHS }));
  return { events: ev, sessions: ss, devices: vi };
}
export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x'), op = u.searchParams.get('op');
  /* Vercel cron sends "Authorization: Bearer $CRON_SECRET" */
  const cron = op === 'purge' && process.env.CRON_SECRET && safeEqual(req.headers.authorization || '', 'Bearer ' + process.env.CRON_SECRET);
  const ADM = cron ? { uid: 0, name: 'Scheduled job' } : await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET' && op === 'purge') return send(res, 200, { ok: true, purged: await purge(pool) });
  if (req.method === 'GET' && op === 'log') {
    const leads = (await pool.query(`select 'lead' kind, id::text ref, created_at, name, email, company, consent_contact, consent_at, consent_text, notice from og_leads order by created_at desc`)).rows;
    const log = (await pool.query(`select 'log' kind, action ref, ts created_at, null name, subject email, null company, null consent_contact, null consent_at, detail consent_text, null notice from og_privacy_log order by ts desc limit 20000`)).rows;
    return send(res, 200, csv([...leads, ...log]), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="oongalee-consent-and-privacy-log.csv"' });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 8 * 1024); } catch { return send(res, 400, { ok: false }); }
  try {
    if (b.op === 'erase') {
      const out = await erasePerson(pool, { leadId: +b.leadId || null, personId: +b.personId || null, token: /^[a-z0-9_-]{3,60}$/.test(b.token || '') ? b.token : null });
      return out ? send(res, 200, { ok: true, erased: out }) : send(res, 404, { ok: false, error: 'Not found.' });
    }
    if (b.op === 'withdraw') {
      const l = (await pool.query(`update og_leads set consent_contact=false, consent_at=null, updated_at=now()
        where id=$1 or lower(email) = (select lower(email) from og_leads where id=$1) or person_id = (select person_id from og_leads where id=$1) returning email`, [+b.leadId || 0])).rows[0];
      if (!l) return send(res, 404, { ok: false });
      await logPrivacy(pool, 'consent_withdrawn', hashEmail(l.email), 'recorded by admin');
      return send(res, 200, { ok: true });
    }
    if (b.op === 'purge') return send(res, 200, { ok: true, purged: await purge(pool) });
  } catch (e) { console.error('privacy', e.message); return send(res, 500, { ok: false, error: 'Could not complete that.' }); }
  return send(res, 400, { ok: false });
}
