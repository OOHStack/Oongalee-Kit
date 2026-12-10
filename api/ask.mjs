/* A question sent from the deck to the Oongalee team. */
import { db } from './_lib/db.mjs';
import { send, readJson, sameOrigin, str, cookies } from './_lib/http.mjs';
import { alertSettings, postAlert, plain, siteUrl } from './_lib/alerts.mjs';
import { personScope, personLead, linkPerson } from './_lib/person.mjs';
const ID = /^[a-z0-9-]{8,40}$/i, EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i, SLIDE = /^[a-z0-9]{1,20}$/;
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 8 * 1024); } catch (e) { return send(res, e.status || 400, { ok: false }); }
  if (b && b.website) return send(res, 200, { ok: true }); // honeypot
  const question = str(b.question, 1000);
  if (!question || question.length < 3) return send(res, 400, { ok: false, error: 'Type your question first.' });
  if (!ID.test(b.vid || '')) return send(res, 400, { ok: false, error: 'Please reload the page and try again.' });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'Questions can’t be sent right now. Please email your Oongalee contact.' });
  try {
    const recent = (await pool.query("select count(*)::int n from og_questions where vid=$1 and created_at > now() - interval '1 hour'", [b.vid])).rows[0].n;
    if (recent >= 5) return send(res, 429, { ok: false, error: 'You’ve sent several questions already. The team will be in touch.' });
    const P = await personScope(pool, { vid: b.vid }), L = await personLead(pool, P);
    let email = str(b.email, 160); if (email) email = email.toLowerCase();
    if (email && !EMAIL.test(email)) return send(res, 400, { ok: false, error: 'That email doesn’t look right.' });
    if (!email && L) email = L.email;
    if (!email) return send(res, 400, { ok: false, error: 'Add your email so the team can reply.' });
    const name = str(b.name, 80) || (L && L.name) || null, company = (L && L.company) || str(b.company, 120) || null;
    const internal = cookies(req).og_internal === '1';
    const slide = SLIDE.test(b.slide || '') ? b.slide : null, version = /^[a-z0-9-]{1,40}$/.test(b.version || '') ? b.version : null;
    const pid = L && email === L.email && P.personId ? P.personId : await linkPerson(pool, { email, name, company });
    const q = (await pool.query(`insert into og_questions (vid, sid, slide, version, ref, name, email, company, question, internal, person_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [b.vid, ID.test(b.sid || '') ? b.sid : null, slide, version, str(b.ref, 60), name, email, company, question, internal, pid])).rows[0];
    const a = await alertSettings(pool).catch(() => null);
    if (a && a.onQuestion !== false && !internal) {
      const who = (name ? plain(name) : 'Someone') + (company ? ' (' + plain(company) + ')' : '');
      await postAlert(a.webhook, `${who} asked a question in the Oongalee deck${slide ? ' on the ' + plain(b.slideName || slide) + ' slide' : ''}: “${plain(question).slice(0, 300)}${question.length > 300 ? '…' : ''}” Reply to ${email}. ${siteUrl(req)}/admin#qV`);
    }
    return send(res, 200, { ok: true, id: q.id, known: !!L });
  } catch (e) { console.error('ask', e.message); return send(res, 500, { ok: false, error: 'Couldn’t send. Please try again.' }); }
}
