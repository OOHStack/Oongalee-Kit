/* A campaign brief sent from the deck's last slide: saved to the admin inbox, linked to the person, and announced in Slack. */
import { db } from './_lib/db.mjs';
import { send, readJson, sameOrigin, str, cookies } from './_lib/http.mjs';
import { alertSettings, postAlert, plain, siteUrl } from './_lib/alerts.mjs';
import { linkPerson } from './_lib/person.mjs';
const ID = /^[a-z0-9-]{8,40}$/i, EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i, DATE = /^\d{4}-\d{2}-\d{2}$/;
const STRAT = ['Add to an OOH plan', 'Extend social or video', 'Own a live sports moment', 'Checkout sponsorship', 'Regional push', 'National reach', 'Not sure yet'];
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 16 * 1024); } catch (e) { return send(res, e.status || 400, { ok: false }); }
  if (b && b.website) return send(res, 200, { ok: true });
  const f = { name: str(b.name, 80), email: (str(b.email, 160) || '').toLowerCase(), phone: str(b.phone, 40), agency: str(b.agency, 120), brand: str(b.client, 120), campaign: str(b.campaign, 120),
    start: DATE.test(b.start || '') ? b.start : null, end: DATE.test(b.end || '') ? b.end : null, strategy: (Array.isArray(b.strategy) ? b.strategy : []).filter(x => STRAT.includes(x)),
    budget: str(b.budget, 40), notes: str(b.notes, 3000) };
  if (!f.name || !EMAIL.test(f.email) || !f.brand) return send(res, 400, { ok: false, error: 'Please add your name, a valid email and the brand.' });
  if (f.start && f.end && f.end < f.start) return send(res, 400, { ok: false, error: 'The flight end date is before the start date.' });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The brief couldn’t be saved right now.' });
  try {
    const vid = ID.test(b.vid || '') ? b.vid : null;
    if (vid && (await pool.query("select count(*)::int n from og_questions where vid=$1 and created_at > now() - interval '1 hour'", [vid])).rows[0].n >= 8) return send(res, 429, { ok: false, error: 'Several briefs were just sent from this browser. The team will be in touch.' });
    const summary = [['Campaign', f.campaign], ['Brand', f.brand], ['Agency', f.agency], ['Flight', f.start || f.end ? `${f.start || 'TBD'} to ${f.end || 'TBD'}` : ''], ['Strategy', f.strategy.join(', ')], ['Budget', f.budget], ['Phone', f.phone], ['Notes', f.notes]]
      .filter(r => r[1]).map(r => r[0] + ': ' + r[1]).join('\n');
    const pid = await linkPerson(pool, { email: f.email, name: f.name, company: f.agency || f.brand, client: f.agency ? f.brand : null });
    const internal = cookies(req).og_internal === '1';
    const row = (await pool.query(`insert into og_questions (kind, vid, sid, slide, version, ref, name, email, company, question, data, internal, person_id) values ('brief',$1,$2,'close',$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [vid, ID.test(b.sid || '') ? b.sid : null, /^[a-z0-9-]{1,40}$/.test(b.version || '') ? b.version : null, str(b.ref, 60), f.name, f.email, f.agency || f.brand, summary, JSON.stringify(f), internal, pid])).rows[0];
    const a = await alertSettings(pool).catch(() => null);
    if (a && a.onQuestion !== false && !internal) {
      await postAlert(a.webhook, `New brief from ${plain(f.name)}${f.agency ? ' (' + plain(f.agency) + ')' : ''} for ${plain(f.brand)}${f.campaign ? ': ' + plain(f.campaign) : ''}${f.budget ? ' · ' + plain(f.budget) : ''}${f.start ? ' · from ' + f.start : ''}. Reply to ${f.email}. ${siteUrl(req)}/admin#qV`);
    }
    return send(res, 200, { ok: true, id: row.id });
  } catch (e) { console.error('brief', e.message); return send(res, 500, { ok: false, error: 'The brief couldn’t be saved. Please try again.' }); }
}
