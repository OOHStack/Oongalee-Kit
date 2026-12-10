/* Optional sign-up from the deck: name, email, company, client. */
import { db } from './_lib/db.mjs';
import { send, readJson, sameOrigin, str } from './_lib/http.mjs';
import { alertSettings, postAlert, who, siteUrl } from './_lib/alerts.mjs';
import { hashEmail, logPrivacy } from './_lib/erase.mjs';
import { linkPerson } from './_lib/person.mjs';
export const NOTICE = 'privacy-notice-2026-12';
const ID = /^[a-z0-9-]{8,40}$/i, EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 8 * 1024); } catch (e) { return send(res, e.status || 400, { ok: false }); }
  if (b && b.website) return send(res, 200, { ok: true }); // honeypot
  const name = str(b.name, 80), email = str(b.email, 160), company = str(b.company, 120), client = str(b.client, 120);
  if (!ID.test(b.vid || '')) return send(res, 400, { ok: false, error: 'Missing visitor id.' });
  if (!name || !email || !EMAIL.test(email) || !company) return send(res, 400, { ok: false, error: 'Please add your name, a valid work email and your company.' });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'Sign-up is not available right now.' });
  try {
    await pool.query(`insert into og_visitors (vid, ref) values ($1,$2) on conflict (vid) do update set last_seen = now()`, [b.vid, str(b.ref, 80)]);
    const consent = !!b.consent, ctext = consent ? (str(b.consentText, 300) || 'Oongalee may contact me about this deck and my plan.') : null;
    const r = await pool.query(`insert into og_leads (vid, sid, name, email, company, client, consent_contact, draw_entry, ref, consent_text, consent_at, notice)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, case when $7 then now() end, $11)
      on conflict (vid) do update set updated_at = now(), name = excluded.name, email = excluded.email, company = excluded.company,
        client = excluded.client, consent_contact = excluded.consent_contact, draw_entry = og_leads.draw_entry or excluded.draw_entry,
        consent_text = excluded.consent_text, consent_at = case when excluded.consent_contact then coalesce(og_leads.consent_at, now()) end, notice = excluded.notice
      returning id, (xmax = 0) as inserted`, [b.vid, ID.test(b.sid || '') ? b.sid : null, name, email.toLowerCase(), company, client, consent, !!b.draw, str(b.ref, 80), ctext, NOTICE]);
    const row = r.rows[0];
    const pid = await linkPerson(pool, { email, name, company, client });
    await pool.query('update og_leads set person_id=$1 where id=$2', [pid, row.id]);
    if (consent) await pool.query('update og_people set unsubscribed_at=null where id=$1 and unsubscribed_at is not null', [pid]);
    await logPrivacy(pool, consent ? 'consent_given' : 'registered_no_consent', hashEmail(email), JSON.stringify({ lead: row.id, notice: NOTICE, text: ctext })).catch(() => {});
    if (row.inserted) {
      const a = await alertSettings(pool).catch(() => null);
      if (a && a.onSignup) await postAlert(a.webhook, `New sign-up on the Oongalee deck: ${who({ name, company })}${consent ? ', happy to be contacted' : ', did not ask to be contacted'}. ${siteUrl(req)}/admin`);
    }
    return send(res, 200, { ok: true, id: row.id });
  } catch (e) { console.error('register', e.message); return send(res, 500, { ok: false, error: 'Could not save. Please try again.' }); }
}
