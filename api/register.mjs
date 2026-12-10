/* Optional sign-up from the deck: name, email, company, client. */
import { db } from './_lib/db.mjs';
import { send, readJson, sameOrigin, str } from './_lib/http.mjs';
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
    const r = await pool.query(`insert into og_leads (vid, sid, name, email, company, client, consent_contact, draw_entry, ref)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      on conflict (vid) do update set updated_at = now(), name = excluded.name, email = excluded.email, company = excluded.company,
        client = excluded.client, consent_contact = excluded.consent_contact, draw_entry = og_leads.draw_entry or excluded.draw_entry
      returning id`, [b.vid, ID.test(b.sid || '') ? b.sid : null, name, email.toLowerCase(), company, client, !!b.consent, !!b.draw, str(b.ref, 80)]);
    return send(res, 200, { ok: true, id: r.rows[0].id });
  } catch (e) { console.error('register', e.message); return send(res, 500, { ok: false, error: 'Could not save. Please try again.' }); }
}
