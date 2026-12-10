/* People: one record per person, holding their emails, sign-ups (one per device), personal links, questions and notes. */
export const STAGES = ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost', 'nurture'];
export const KINDS = ['agency', 'direct', 'other'];
/* find the person for an email, or create one. Until someone edits the person in the admin, the latest details given win; after that they only fill blanks. */
export async function linkPerson(q, { email, name, company, client }) {
  const em = email ? String(email).trim().toLowerCase() : null;
  if (em) {
    let r = (await q.query('select person_id from og_person_emails where email=$1', [em])).rows[0];
    if (r) {
      await q.query(`update og_people set name = case when edited then coalesce(nullif(name,''), $2) else coalesce($2, name) end,
        company = case when edited then coalesce(nullif(company,''), $3) else coalesce($3, company) end, updated_at = now() where id=$1`, [r.person_id, name || null, company || null]);
      if (client) await addClient(q, r.person_id, client);
      return +r.person_id;
    }
    const id = +(await q.query('insert into og_people (name, email, company, clients) values ($1,$2,$3,$4) returning id', [name || null, em, company || null, client ? [String(client).trim().slice(0, 60)] : []])).rows[0].id;
    const ok = await q.query('insert into og_person_emails (email, person_id) values ($1,$2) on conflict do nothing returning email', [em, id]);
    if (!ok.rowCount) { await q.query('delete from og_people where id=$1', [id]); r = (await q.query('select person_id from og_person_emails where email=$1', [em])).rows[0]; return +r.person_id; }
    return id;
  }
  return +(await q.query('insert into og_people (name, company) values ($1,$2) returning id', [name || null, company || null])).rows[0].id;
}
/* a brand someone named at sign-up joins their client list (case-insensitive, no duplicates) */
export async function addClient(q, pid, client) {
  const c = String(client || '').trim().slice(0, 60); if (!c) return;
  await q.query(`update og_people set clients = array_append(clients, $2) where id=$1 and not exists (select 1 from unnest(clients) x where lower(x) = lower($2))`, [pid, c]);
}
/* everything tied to one person, from any starting point: a sign-up, a device, a personal link or the person */
export async function personScope(q, seed) {
  let pid = seed.personId ? +seed.personId : null;
  if (!pid && seed.leadId) pid = +((await q.query('select person_id from og_leads where id=$1', [seed.leadId])).rows[0] || {}).person_id || null;
  if (!pid && seed.vid) pid = +((await q.query('select person_id from og_leads where vid=$1', [seed.vid])).rows[0] || {}).person_id || null;
  if (!pid && seed.token) pid = +((await q.query('select person_id from og_recipients where token=$1', [seed.token])).rows[0] || {}).person_id || null;
  if (!pid) {
    const vids = seed.vid ? [seed.vid] : [], tokens = seed.token ? [seed.token] : [];
    return { personId: null, emails: [], vids, tokens, leadIds: [] };
  }
  /* one after another: q may be a single client inside a transaction */
  const E = await q.query('select email from og_person_emails where person_id=$1', [pid]);
  const L = await q.query('select id, vid from og_leads where person_id=$1', [pid]);
  const T = await q.query('select token from og_recipients where person_id=$1', [pid]);
  const vids = new Set(L.rows.map(r => r.vid).filter(Boolean)); if (seed.vid) vids.add(seed.vid);
  return { personId: pid, emails: E.rows.map(r => r.email), vids: [...vids], tokens: T.rows.map(r => r.token), leadIds: L.rows.map(r => +r.id) };
}
/* a person's sign-up summary: consent and giveaway entry count if given on any device */
export async function personLead(q, P) {
  if (!P || !P.leadIds || !P.leadIds.length) return null;
  const rows = (await q.query('select * from og_leads where id = any($1) order by created_at desc', [P.leadIds])).rows;
  if (!rows.length) return null;
  const p = P.personId ? (await q.query('select * from og_people where id=$1', [P.personId])).rows[0] : null;
  const l = { ...rows[0] }, c = rows.filter(r => r.consent_contact).sort((a, b) => new Date(b.consent_at || 0) - new Date(a.consent_at || 0))[0];
  if (p) { l.name = p.name || l.name; l.company = p.company || l.company; l.email = p.email || l.email; l.person_id = p.id; }
  l.consent_contact = !!c; if (c) { l.consent_at = c.consent_at; l.consent_text = c.consent_text; }
  l.draw_entry = rows.some(r => r.draw_entry); l.devices = rows.length; l.first_registered = rows[rows.length - 1].created_at; l.ids = rows.map(r => +r.id);
  return l;
}
/* per-person activity, for lists: visits, devices, time, last seen, sign-ups, questions, notes */
export const PEOPLE_STATS = `
  pv as (select person_id pid, vid, null::text tok from og_leads where person_id is not null and vid is not null
         union all select person_id, null, token from og_recipients where person_id is not null),
  ps as (select distinct p.pid, s.sid, s.vid, s.started_at, s.last_at, s.duration_ms from pv p
         join og_sessions s on ((p.vid is not null and s.vid = p.vid) or (p.tok is not null and s.ref = p.tok)) where not s.internal),
  sa as (select pid, count(*)::int visits, count(distinct vid)::int devices, coalesce(sum(duration_ms),0)::float ms, max(last_at) last_active, min(started_at) first_seen from ps group by pid),
  la as (select person_id pid, min(created_at) signed_up, bool_or(consent_contact) consent, bool_or(draw_entry) draw, count(*)::int signups from og_leads where person_id is not null group by person_id),
  ra as (select person_id pid, count(*)::int links from og_recipients where person_id is not null group by person_id),
  qa as (select person_id pid, count(*)::int questions, count(*) filter (where status='open')::int open_q from og_questions where person_id is not null group by person_id),
  na as (select person_id pid, count(*)::int notes, max(ts) last_note from og_notes group by person_id),
  ea as (select person_id pid, array_agg(email order by email) emails from og_person_emails group by person_id)`;
export const PEOPLE_SELECT = `p.*, coalesce(sa.visits,0) visits, coalesce(sa.devices,0) devices, coalesce(sa.ms,0) ms, sa.last_active, sa.first_seen,
  la.signed_up, coalesce(la.consent,false) consent, coalesce(la.draw,false) draw, coalesce(la.signups,0) signups, coalesce(ra.links,0) links,
  coalesce(qa.questions,0) questions, coalesce(qa.open_q,0) open_q, coalesce(na.notes,0) notes, na.last_note, coalesce(ea.emails,'{}') emails,
  (select count(*)::int from ps where ps.pid = p.id and la.signed_up is not null and ps.started_at > la.signed_up) return_visits`;
export const PEOPLE_JOINS = `left join sa on sa.pid=p.id left join la on la.pid=p.id left join ra on ra.pid=p.id left join qa on qa.pid=p.id left join na on na.pid=p.id left join ea on ea.pid=p.id`;
