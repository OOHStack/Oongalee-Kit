import { send, requireAdmin } from '../_lib/http.mjs';
import { dbUrl, db } from '../_lib/db.mjs';
export default async function handler(req, res) {
  const u = await requireAdmin(req).catch(() => null);
  let must = false;
  if (u && u.uid) { const pool = await db().catch(() => null); if (pool) must = !!((await pool.query('select must_change from og_admins where id=$1', [u.uid])).rows[0] || {}).must_change; }
  return send(res, 200, { ok: true, admin: !!u, user: u ? { name: u.name, email: u.email || null, owner: !!u.owner, mustChange: must } : null, db: !!dbUrl(), configured: !!(process.env.ADMIN_PASSWORD && process.env.ADMIN_SESSION_SECRET) });
}
