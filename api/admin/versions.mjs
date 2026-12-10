import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin } from '../_lib/http.mjs';
import { cleanVersion, validSlug, SLOTS, SLIDE_IDS } from '../_lib/settings.mjs';
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') {
    const rows = (await pool.query(`select v.*, (select count(*) from og_sessions s where s.version=v.slug and not s.internal)::int sessions,
      (select count(distinct vid) from og_sessions s where s.version=v.slug and not s.internal)::int visitors, (select max(last_at) from og_sessions s where s.version=v.slug and not s.internal) last_visit
      from og_versions v order by v.updated_at desc`)).rows;
    return send(res, 200, { ok: true, versions: rows, slots: SLOTS, slides: SLIDE_IDS });
  }
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  const u = new URL(req.url, 'http://x');
  if (req.method === 'DELETE') { await pool.query('delete from og_versions where slug=$1', [u.searchParams.get('slug') || '']); return send(res, 200, { ok: true }); }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  let b; try { b = await readJson(req, 64 * 1024); } catch { return send(res, 400, { ok: false }); }
  const v = cleanVersion(b);
  if (!validSlug(v.slug)) return send(res, 400, { ok: false, error: 'Use 1 to 40 lowercase letters, numbers or hyphens, not a slide name or reserved word.' });
  if (!v.agency) return send(res, 400, { ok: false, error: 'Enter the account name: the agency, or the brand if they buy direct.' });
  if (b.originalSlug && b.originalSlug !== v.slug) {
    const clash = await pool.query('select 1 from og_versions where slug=$1', [v.slug]);
    if (clash.rows.length) return send(res, 409, { ok: false, error: 'That link name is already used.' });
    await pool.query('update og_versions set slug=$1 where slug=$2', [v.slug, b.originalSlug]);
  } else if (b.isNew) {
    const clash = await pool.query('select 1 from og_versions where slug=$1', [v.slug]);
    if (clash.rows.length) return send(res, 409, { ok: false, error: 'That link name is already used.' });
  }
  await pool.query(`insert into og_versions (slug, agency, agency_short, client, category, enabled, config) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (slug) do update set agency=excluded.agency, agency_short=excluded.agency_short, client=excluded.client, category=excluded.category, enabled=excluded.enabled, config=excluded.config, updated_at=now()`,
    [v.slug, v.agency, v.agency_short, v.client, v.category, v.enabled, JSON.stringify(v.config)]);
  return send(res, 200, { ok: true, version: v });
}
