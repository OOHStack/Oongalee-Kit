/* Deletes everything stored about a person: lead record, recipient record, their visits and events. */
import crypto from 'node:crypto';
export const hashEmail = e => e ? 'sha256:' + crypto.createHash('sha256').update(String(e).trim().toLowerCase()).digest('hex').slice(0, 16) : null;
export async function logPrivacy(q, action, subject, detail) {
  await q.query('insert into og_privacy_log (action, subject, detail) values ($1,$2,$3)', [action, subject || null, detail || null]);
}
/* seed: { leadId, token }. Follows the same email across leads and recipients. */
export async function erasePerson(pool, seed) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const emails = new Set(), tokens = new Set(), vids = new Set(), leadIds = new Set();
    if (seed.leadId) { const l = (await c.query('select id, vid, email from og_leads where id=$1', [seed.leadId])).rows[0]; if (l) { leadIds.add(l.id); if (l.vid) vids.add(l.vid); if (l.email) emails.add(l.email.toLowerCase()); } }
    if (seed.token) { const r = (await c.query('select token, email from og_recipients where token=$1', [seed.token])).rows[0]; if (r) { tokens.add(r.token); if (r.email) emails.add(r.email.toLowerCase()); } }
    if (!leadIds.size && !tokens.size) { await c.query('rollback'); return null; }
    const E = [...emails];
    if (E.length) {
      (await c.query('select id, vid from og_leads where lower(email) = any($1)', [E])).rows.forEach(l => { leadIds.add(l.id); if (l.vid) vids.add(l.vid); });
      (await c.query('select token from og_recipients where lower(email) = any($1)', [E])).rows.forEach(r => tokens.add(r.token));
    }
    if (tokens.size) (await c.query('select distinct vid from og_sessions where ref = any($1)', [[...tokens]])).rows.forEach(r => vids.add(r.vid));
    const V = [...vids], T = [...tokens];
    const ev = (await c.query('delete from og_events where vid = any($1)', [V])).rowCount;
    const ss = (await c.query('delete from og_sessions where vid = any($1) or ref = any($2)', [V, T])).rowCount;
    await c.query('delete from og_visitors where vid = any($1)', [V]);
    const ld = (await c.query('delete from og_leads where id = any($1)', [[...leadIds]])).rowCount;
    const rc = (await c.query('delete from og_recipients where token = any($1)', [T])).rowCount;
    const qs = (await c.query('delete from og_questions where vid = any($1) or ref = any($2) or lower(email) = any($3)', [V, T, E])).rowCount;
    await c.query("update og_draws set winner_name='Removed on request', winner_company=null, lead_id=null where lead_id = any($1)", [[...leadIds]]);
    const out = { leads: ld, recipients: rc, sessions: ss, events: ev, questions: qs, devices: V.length };
    for (const e of E.length ? E : [null]) await logPrivacy(c, 'erased', hashEmail(e) || 'token:' + T.join(','), JSON.stringify(out));
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { c.release(); }
}
