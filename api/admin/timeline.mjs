/* one visitor's (or lead's) sessions and event timeline */
import { db } from '../_lib/db.mjs';
import { send, isAdmin } from '../_lib/http.mjs';
export default async function handler(req, res) {
  if (!isAdmin(req)) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false });
  const u = new URL(req.url, 'http://x');
  let vid = u.searchParams.get('vid'); const lead = u.searchParams.get('lead');
  try {
    let l = null;
    if (lead) { l = (await pool.query('select * from og_leads where id=$1', [+lead || 0])).rows[0] || null; vid = l && l.vid; }
    else if (vid) l = (await pool.query('select * from og_leads where vid=$1', [vid])).rows[0] || null;
    if (!vid) return send(res, 404, { ok: false });
    const sessions = (await pool.query('select * from og_sessions where vid=$1 order by started_at desc limit 50', [vid])).rows;
    const events = (await pool.query(`select sid, ts, name, slide, idx, label, value, num from og_events where vid=$1 order by ts desc limit 800`, [vid])).rows;
    return send(res, 200, { ok: true, lead: l, vid, sessions, events });
  } catch (e) { console.error(e); return send(res, 500, { ok: false }); }
}
