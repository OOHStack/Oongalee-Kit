/* People: a light contact book: who they are, where they work, their clients, notes, and what they did in the deck. */
import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin, str } from '../_lib/http.mjs';
import { STAGES, KINDS, PEOPLE_STATS, PEOPLE_SELECT, PEOPLE_JOINS, personScope } from '../_lib/person.mjs';
import { BASES, emailStatus, unsubLink } from '../_lib/consent.mjs';
import { siteUrl } from '../_lib/alerts.mjs';
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i, NOTE_KINDS = ['note', 'call', 'email', 'meeting'];
const STAGE_LABEL = { new: 'New', contacted: 'Contacted', meeting: 'Meeting booked', proposal: 'Proposal sent', won: 'Won', lost: 'Lost', nurture: 'Nurture' };
const tagsOf = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(t => String(t).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 30)).filter(Boolean))].slice(0, 12);
const csv = rows => {
  if (!rows.length) return 'no people\n';
  const cols = Object.keys(rows[0]);
  const cell = v => { if (v == null) return ''; let s = v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join('; ') : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
};
const listOf = (v, n = 30, max = 20) => { const m = new Map(); for (const t of (Array.isArray(v) ? v : String(v || '').split(',')).map(t => String(t).trim().replace(/\s+/g, ' ').slice(0, n)).filter(Boolean)) if (!m.has(t.toLowerCase())) m.set(t.toLowerCase(), t); return [...m.values()].slice(0, max); };
const fields = b => ({ name: str(b.name, 80), company: str(b.company, 120), title: str(b.title, 80), phone: str(b.phone, 40), clients: listOf(b.clients, 60, 40),
  kind: KINDS.includes(b.kind) ? b.kind : null, stage: STAGES.includes(b.stage) ? b.stage : 'new', tags: tagsOf(b.tags),
  next_step: str(b.next_step, 200), next_date: /^\d{4}-\d{2}-\d{2}$/.test(b.next_date || '') ? b.next_date : null, owner: str(b.owner, 60),
  consent_basis: BASES[b.consent_basis] ? b.consent_basis : null, consent_source: str(b.consent_source, 200), consent_date: /^\d{4}-\d{2}-\d{2}$/.test(b.consent_date || '') ? b.consent_date : null });
async function list(pool, site) {
  const rows = (await pool.query(`with ${PEOPLE_STATS} select ${PEOPLE_SELECT}, (select max(consent_at) from og_leads where person_id = p.id and consent_contact) consent_at from og_people p ${PEOPLE_JOINS} order by coalesce(sa.last_active, p.updated_at) desc limit 3000`)).rows;
  return rows.map(p => ({ ...p, email_status: emailStatus(p), unsub: unsubLink(site, p.id) }));
}
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET') {
    if (u.searchParams.get('export') === 'csv') {
      const rows = (await list(pool, siteUrl(req))).map(p => ({ name: p.name, email: p.email, other_emails: (p.emails || []).filter(e => e !== p.email), company: p.company, title: p.title, phone: p.phone,
        type: p.kind, clients: p.clients, tags: p.tags, signed_up: p.signed_up, contact_consent: p.consent, visits: p.visits, minutes: Math.round(p.ms / 6e4),
        last_active: p.last_active, questions: p.questions, notes: p.notes, email_status: p.email_status.label, can_email: p.email_status.ok ? 'yes' : 'no', consent_basis: BASES[p.consent_basis] || '', consent_source: p.consent_source, consent_date: p.consent_date, unsubscribe_link: p.unsub, created: p.created_at }));
      return send(res, 200, csv(rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="oongalee-people.csv"' });
    }
    const id = +u.searchParams.get('id') || 0;
    if (!id) return send(res, 200, { ok: true, people: await list(pool, siteUrl(req)), stages: STAGES, kinds: KINDS, bases: BASES });
    const person = (await pool.query('select * from og_people where id=$1', [id])).rows[0];
    if (!person) return send(res, 404, { ok: false, error: 'Not found. They may have been merged or deleted.' });
    const P = await personScope(pool, { personId: id });
    const [notes, signups, links, questions, sessions, events, draws, thanks] = await Promise.all([
      pool.query('select * from og_notes where person_id=$1 order by ts desc', [id]),
      pool.query('select id, vid, name, email, company, client, created_at, consent_contact, consent_at, consent_text, draw_entry from og_leads where person_id=$1 order by created_at', [id]),
      pool.query(`select r.*, (select count(*)::int from og_sessions s where s.ref = r.token and not s.internal) visits, (select max(last_at) from og_sessions s where s.ref = r.token and not s.internal) last_open
        from og_recipients r where r.person_id=$1 order by r.created_at`, [id]),
      pool.query('select * from og_questions where person_id=$1 order by created_at desc', [id]),
      pool.query('select * from og_sessions where (vid = any($1) or ref = any($2)) order by started_at desc limit 100', [P.vids, P.tokens]),
      pool.query(`select e.sid, e.ts, e.name, e.slide, e.label, e.value, e.num from og_events e join og_sessions s on s.sid = e.sid where (s.vid = any($1) or s.ref = any($2)) order by e.ts desc limit 1200`, [P.vids, P.tokens]),
      pool.query('select month, prize, status from og_draws where lead_id = any($1) and not practice order by month desc', [P.leadIds]),
      pool.query("select month, what, value, status from og_thanks where person_id=$1 and status <> 'declined' order by created_at desc", [id])]);
    const cons = signups.rows.filter(x => x.consent_contact).sort((a, b) => new Date(b.consent_at) - new Date(a.consent_at))[0];
    return send(res, 200, { ok: true, email_status: emailStatus({ ...person, consent: !!cons, consent_at: cons && cons.consent_at }), unsub: unsubLink(siteUrl(req), id), bases: BASES, person, emails: P.emails.sort((a, b) => (a === person.email ? -1 : b === person.email ? 1 : a.localeCompare(b))), notes: notes.rows, signups: signups.rows,
      links: links.rows, questions: questions.rows, sessions: sessions.rows, events: events.rows, draws: draws.rows, thanks: thanks.rows, stages: STAGES, kinds: KINDS });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 32 * 1024); } catch { return send(res, 400, { ok: false }); }
  const id = +b.id || 0;
  const owned = async email => (await pool.query('select e.person_id, p.name from og_person_emails e join og_people p on p.id = e.person_id where e.email=$1', [email])).rows[0];
  try {
    if (b.op === 'create') {
      const f = fields(b), email = str(b.email, 160) ? str(b.email, 160).toLowerCase() : null;
      if (!f.name && !email) return send(res, 400, { ok: false, error: 'Add at least a name or an email.' });
      if (email && !EMAIL.test(email)) return send(res, 400, { ok: false, error: 'That email looks wrong.' });
      if (email) { const o = await owned(email); if (o) return send(res, 409, { ok: false, error: `${o.name || 'Someone'} already has that email.`, otherId: +o.person_id }); }
      const p = (await pool.query(`insert into og_people (name, email, company, title, phone, kind, stage, tags, next_step, next_date, owner, clients, edited) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true) returning id`,
        [f.name, email, f.company, f.title, f.phone, f.kind, f.stage, f.tags, f.next_step, f.next_date, f.owner, f.clients])).rows[0];
      if (email) await pool.query('insert into og_person_emails (email, person_id) values ($1,$2)', [email, p.id]);
      await pool.query("insert into og_notes (person_id, kind, body) values ($1,'system','Added by hand')", [p.id]);
      return send(res, 200, { ok: true, id: +p.id });
    }
    const cur = id ? (await pool.query('select * from og_people where id=$1', [id])).rows[0] : null;
    if (b.op !== 'deleteNote' && b.op !== 'editNote' && !cur) return send(res, 404, { ok: false, error: 'Not found.' });
    if (b.op === 'update') {
      const f = fields(Object.assign({}, cur, b));
      await pool.query(`update og_people set name=$2, company=$3, title=$4, phone=$5, kind=$6, stage=$7, tags=$8, next_step=$9, next_date=$10, owner=$11, clients=$12,
        consent_basis=$13, consent_source=$14, consent_date=$15, edited=true, updated_at=now() where id=$1`,
        [id, f.name, f.company, f.title, f.phone, f.kind, f.stage, f.tags, f.next_step, f.next_date, f.owner, f.clients, f.consent_basis, f.consent_source, f.consent_date]);
      if (b.resubscribe === true && cur.unsubscribed_at) await pool.query('update og_people set unsubscribed_at=null where id=$1', [id]);
      if (f.stage !== cur.stage) await pool.query("insert into og_notes (person_id, kind, body) values ($1,'stage',$2)", [id, `Stage: ${STAGE_LABEL[cur.stage] || cur.stage} → ${STAGE_LABEL[f.stage]}`]);
      return send(res, 200, { ok: true });
    }
    if (b.op === 'addEmail' || b.op === 'primaryEmail' || b.op === 'removeEmail') {
      const email = str(b.email, 160) ? str(b.email, 160).toLowerCase() : '';
      if (!EMAIL.test(email)) return send(res, 400, { ok: false, error: 'That email looks wrong.' });
      const o = await owned(email);
      if (b.op === 'addEmail') {
        if (o && +o.person_id !== id) return send(res, 409, { ok: false, error: `That email belongs to ${o.name || 'another person'}. Merge them instead.`, otherId: +o.person_id });
        if (!o) await pool.query('insert into og_person_emails (email, person_id) values ($1,$2)', [email, id]);
        if (!cur.email) await pool.query('update og_people set email=$2, updated_at=now() where id=$1', [id, email]);
        /* records already holding this email join the person */
        await pool.query('update og_leads set person_id=$1 where lower(email)=$2 and person_id is distinct from $1', [id, email]);
        await pool.query('update og_recipients set person_id=$1 where lower(email)=$2 and person_id is distinct from $1', [id, email]);
        await pool.query('update og_questions set person_id=$1 where lower(email)=$2 and person_id is distinct from $1', [id, email]);
        return send(res, 200, { ok: true });
      }
      if (!o || +o.person_id !== id) return send(res, 404, { ok: false, error: 'That email isn’t on this person.' });
      if (b.op === 'primaryEmail') { await pool.query('update og_people set email=$2, updated_at=now() where id=$1', [id, email]); return send(res, 200, { ok: true }); }
      await pool.query('delete from og_person_emails where email=$1', [email]);
      if (cur.email === email) await pool.query('update og_people set email=(select email from og_person_emails where person_id=$1 order by email limit 1), updated_at=now() where id=$1', [id]);
      return send(res, 200, { ok: true });
    }
    if (b.op === 'note') {
      const body = str(b.body, 4000);
      if (!body) return send(res, 400, { ok: false, error: 'Write the note first.' });
      const n = (await pool.query('insert into og_notes (person_id, kind, body, author) values ($1,$2,$3,$4) returning *', [id, NOTE_KINDS.includes(b.kind) ? b.kind : 'note', body, ADM.name])).rows[0];
      await pool.query('update og_people set updated_at=now() where id=$1', [id]);
      return send(res, 200, { ok: true, note: n });
    }
    if (b.op === 'editNote') {
      const body = str(b.body, 4000); if (!body) return send(res, 400, { ok: false, error: 'A note can’t be empty.' });
      await pool.query("update og_notes set body=$2 where id=$1 and kind in ('note','call','email','meeting')", [+b.noteId || 0, body]);
      return send(res, 200, { ok: true });
    }
    if (b.op === 'deleteNote') { await pool.query("delete from og_notes where id=$1 and kind in ('note','call','email','meeting')", [+b.noteId || 0]); return send(res, 200, { ok: true }); }
    if (b.op === 'merge') {
      const from = +b.from || 0;
      if (!from || from === id) return send(res, 400, { ok: false, error: 'Pick a different person to merge.' });
      const c = await pool.connect();
      try {
        await c.query('begin');
        const other = (await c.query('select * from og_people where id=$1 for update', [from])).rows[0];
        if (!other) { await c.query('rollback'); return send(res, 404, { ok: false, error: 'The other person no longer exists.' }); }
        for (const t of ['og_leads', 'og_recipients', 'og_questions', 'og_notes', 'og_person_emails']) await c.query(`update ${t} set person_id=$1 where person_id=$2`, [id, from]);
        const pick = (a, z) => (a == null || a === '' ? z : a);
        const keepStage = cur.stage === 'new' ? other.stage : cur.stage;
        await c.query(`update og_people set name=$2, email=$3, company=$4, title=$5, phone=$6, kind=$7, stage=$8, tags=$9, next_step=$10, next_date=$11, owner=$12, created_at=least(created_at,$13), clients=$14, updated_at=now() where id=$1`,
          [id, pick(cur.name, other.name), pick(cur.email, other.email), pick(cur.company, other.company), pick(cur.title, other.title), pick(cur.phone, other.phone), pick(cur.kind, other.kind), keepStage,
           tagsOf([...(cur.tags || []), ...(other.tags || [])]), pick(cur.next_step, other.next_step), pick(cur.next_date, other.next_date), pick(cur.owner, other.owner), other.created_at, listOf([...(cur.clients || []), ...(other.clients || [])], 60, 40)]);
        await c.query("insert into og_notes (person_id, kind, body) values ($1,'system',$2)", [id, `Merged with ${other.name || 'a record'}${other.email ? ' (' + other.email + ')' : ''}`]);
        await c.query('delete from og_people where id=$1', [from]);
        await c.query('commit');
      } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
      return send(res, 200, { ok: true, id });
    }
  } catch (e) { console.error('people', e.message); return send(res, 500, { ok: false, error: 'Could not save that.' }); }
  return send(res, 400, { ok: false });
}
