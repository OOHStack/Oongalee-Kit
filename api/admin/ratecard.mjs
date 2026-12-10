import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin } from '../_lib/http.mjs';
import { getSetting, setSetting, cleanRatecard } from '../_lib/settings.mjs';
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') return send(res, 200, { ok: true, ratecard: await getSetting(pool, 'ratecard', null) });
  if (req.method !== 'POST' || !sameOrigin(req)) return send(res, 405, { ok: false });
  let b; try { b = await readJson(req, 8192); } catch { return send(res, 400, { ok: false }); }
  const rc = cleanRatecard(b); await setSetting(pool, 'ratecard', rc);
  return send(res, 200, { ok: true, ratecard: rc });
}
