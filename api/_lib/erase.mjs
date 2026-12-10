/* Deletes everything stored about a person: lead record, recipient record, their visits and events. */
import crypto from 'node:crypto';
export const hashEmail = e => e ? 'sha256:' + crypto.createHash('sha256').update(String(e).trim().toLowerCase()).digest('hex').slice(0, 16) : null;
export async function logPrivacy(q, action, subject, detail) {
  await q.query('insert into og_privacy_log (action, subject, detail) values ($1,$2,$3)', [action, subject || null, detail || null]);
}
/* seed: { leadId, token, personId }. Deletes the person and everything tied to them: emails, notes, sign-ups on every device, personal links, questions, visits. */
export async function erasePerson(pool, seed) {
  const { personScope } = await import('./person.mjs');
  const c = await pool.connect();
  try {
    await c.query('begin');
    const P = await personScope(c, seed);
    const emails = new Set(P.emails), tokens = new Set(P.tokens), vids = new Set(P.vids), leadIds = new Set(P.leadIds);
    /* records from before people existed: the starting row itself, and anything sharing its email */
    if (seed.leadId) { const l = (await c.query('select id, vid, email from og_leads where id=$1', [seed.leadId])).rows[0]; if (l) { leadIds.add(+l.id); if (l.vid) vids.add(l.vid); if (l.email) emails.add(l.email.toLowerCase()); } }
    if (seed.token) { const r = (await c.query('select token, email from og_recipients where token=$1', [seed.token])).rows[0]; if (r) { tokens.add(r.token); if (r.email) emails.add(r.email.toLowerCase()); } }
    if (!P.personId && !leadIds.size && !tokens.size) { await c.query('rollback'); return null; }
    const E = [...emails];
    if (E.length) {
      (await c.query('select id, vid from og_leads where lower(email) = any($1)', [E])).rows.forEach(l => { leadIds.add(+l.id); if (l.vid) vids.add(l.vid); });
      (await c.query('select token from og_recipients where lower(email) = any($1)', [E])).rows.forEach(r => tokens.add(r.token));
    }
    if (tokens.size) (await c.query('select distinct vid from og_sessions where ref = any($1)', [[...tokens]])).rows.forEach(r => vids.add(r.vid));
    const V = [...vids], T = [...tokens], L = [...leadIds], pid = P.personId || 0;
    const ev = (await c.query('delete from og_events where vid = any($1)', [V])).rowCount;
    const ss = (await c.query('delete from og_sessions where vid = any($1) or ref = any($2)', [V, T])).rowCount;
    await c.query('delete from og_visitors where vid = any($1)', [V]);
    await c.query("update og_draws set winner_name='Removed on request', winner_company=null, lead_id=null where lead_id = any($1)", [L]);
    await c.query("update og_thanks set name='Removed on request', company=null, lead_id=null, person_id=null, notes=null where lead_id = any($1) or person_id=$2", [L, pid]);
    const ld = (await c.query('delete from og_leads where id = any($1) or person_id=$2', [L, pid])).rowCount;
    const rc = (await c.query('delete from og_recipients where token = any($1) or person_id=$2', [T, pid])).rowCount;
    const qs = (await c.query('delete from og_questions where vid = any($1) or ref = any($2) or lower(email) = any($3) or person_id=$4', [V, T, E, pid])).rowCount;
    const nt = (await c.query('delete from og_notes where person_id=$1', [pid])).rowCount;
    await c.query('delete from og_person_emails where person_id=$1 or email = any($2)', [pid, E]);
    const pp = (await c.query('delete from og_people where id=$1', [pid])).rowCount;
    const out = { people: pp, leads: ld, recipients: rc, sessions: ss, events: ev, questions: qs, notes: nt, devices: V.length };
    for (const e of E.length ? E : [null]) await logPrivacy(c, 'erased', hashEmail(e) || (T.length ? 'token:' + T.join(',') : 'person:' + pid), JSON.stringify(out));
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { c.release(); }
}
