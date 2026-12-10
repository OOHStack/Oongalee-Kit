/* Questions inbox. */
import { db } from '../_lib/db.mjs';
import { send, readJson, isAdmin, sameOrigin, str } from '../_lib/http.mjs';
export default async function handler(req, res) {
  if (!isAdmin(req)) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') {
    const rows = (await pool.query('select * from og_questions order by (status = \'open\') desc, created_at desc limit 1000')).rows;
    return send(res, 200, { ok: true, questions: rows, open: rows.filter(r => r.status === 'open' && !r.internal).length });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 8 * 1024); } catch { return send(res, 400, { ok: false }); }
  if (!['open', 'answered', 'closed'].includes(b.status)) return send(res, 400, { ok: false });
  await pool.query(`update og_questions set status=$2, notes=coalesce($3, notes), answered_at = case when $2='answered' then coalesce(answered_at, now()) when $2='open' then null else answered_at end where id=$1`,
    [+b.id || 0, b.status, b.notes == null ? null : str(b.notes, 1000)]);
  return send(res, 200, { ok: true });
}
