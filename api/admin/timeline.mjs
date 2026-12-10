/* one person's visits and event timeline: everything tied to the same email across devices and their personal link */
import { db } from '../_lib/db.mjs';
import { send, requireAdmin } from '../_lib/http.mjs';
import { personScope, personLead } from '../_lib/person.mjs';
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false });
  const u = new URL(req.url, 'http://x');
  const vid = u.searchParams.get('vid'), lead = u.searchParams.get('lead'), ref = u.searchParams.get('ref');
  try {
    const seed = ref && /^[a-z0-9_-]{3,60}$/.test(ref) ? { token: ref } : lead ? { leadId: +lead || 0 } : vid && /^[a-z0-9-]{8,40}$/i.test(vid) ? { vid } : null;
    if (!seed) return send(res, 404, { ok: false });
    const P = await personScope(pool, seed);
    if (!P.vids.length && !P.tokens.length) return send(res, 404, { ok: false });
    const recipient = P.tokens.length ? (await pool.query('select * from og_recipients where token = any($1) order by created_at limit 1', [P.tokens])).rows[0] || null : null;
    const l = await personLead(pool, P);
    const sessions = (await pool.query('select * from og_sessions where vid = any($1) or ref = any($2) order by started_at desc limit 100', [P.vids, P.tokens])).rows;
    const events = (await pool.query(`select e.sid, e.ts, e.name, e.slide, e.idx, e.label, e.value, e.num from og_events e join og_sessions s on s.sid=e.sid
      where s.vid = any($1) or s.ref = any($2) order by e.ts desc limit 1200`, [P.vids, P.tokens])).rows;
    return send(res, 200, { ok: true, person_id: P.personId, recipient: seed.token ? recipient : (recipient || null), lead: l, vid: seed.vid || null, devices: new Set(sessions.map(s => s.vid)).size, sessions, events });
  } catch (e) { console.error(e); return send(res, 500, { ok: false }); }
}
