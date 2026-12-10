import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin } from '../_lib/http.mjs';
import { normalise, summarise, prov, PROVINCES } from '../_lib/inventory.mjs';
import { getSetting, setSetting } from '../_lib/settings.mjs';
const iso = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : new Date().toISOString().slice(0, 10));
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') {
    const inv = await getSetting(pool, 'inventory', null);
    const venues = (await pool.query('select name, partner, address, city, province, market, units, lat, lon, status from og_venues order by province, city, name limit 5000')).rows;
    return send(res, 200, { ok: true, inventory: inv, venues, provinces: PROVINCES });
  }
  if (req.method !== 'POST' || !sameOrigin(req)) return send(res, 405, { ok: false });
  let b; try { b = await readJson(req, 3 * 1024 * 1024); } catch (e) { return send(res, e.status || 400, { ok: false, error: 'File too large or not readable.' }); }
  if (b.mode === 'preview' || b.mode === 'replace') {
    const { venues, issues } = normalise(b.rows);
    if (!venues.length) return send(res, 400, { ok: false, error: 'No venue rows found.' });
    const sum = summarise(venues);
    if (b.mode === 'preview') return send(res, 200, { ok: true, summary: sum, issues: issues.slice(0, 200), issueCount: issues.length, sample: venues.slice(0, 8) });
    const client = await pool.connect();
    try {
      await client.query('begin'); await client.query('delete from og_venues');
      for (let i = 0; i < venues.length; i += 200) {
        const chunk = venues.slice(i, i + 200), vals = [], params = [];
        chunk.forEach((v, j) => { const r = [v.name, v.partner, v.address, v.city, v.province, v.market, v.units, v.lat, v.lon, v.inactive ? (v.status || 'inactive') : v.status]; vals.push('(' + r.map((_, k) => '$' + (j * 10 + k + 1)).join(',') + ')'); params.push(...r); });
        await client.query(`insert into og_venues (name, partner, address, city, province, market, units, lat, lon, status) values ${vals.join(',')}`, params);
      }
      await client.query('commit');
    } catch (e) { await client.query('rollback').catch(() => {}); console.error(e); return send(res, 500, { ok: false, error: 'Could not save the venue list.' }); } finally { client.release(); }
    const inv = { ...sum, asOf: iso(b.asOf), source: String(b.source || 'Uploaded venue list').slice(0, 120), mode: 'list', updatedAt: new Date().toISOString() };
    await setSetting(pool, 'inventory', inv);
    return send(res, 200, { ok: true, inventory: inv, issueCount: issues.length });
  }
  if (b.mode === 'summary') {
    const s = b.summary || {}, n = v => Math.max(0, Math.round(+v || 0));
    const provinces = {}; for (const [k, v] of Object.entries(s.provinces || {})) { const p = prov(k); if (p) provinces[p] = { venues: n(v.venues), units: n(v.units) }; }
    const markets = (Array.isArray(s.markets) ? s.markets : []).filter(m => m && m.market).slice(0, 80).map(m => ({ market: String(m.market).slice(0, 60), province: prov(m.province), venues: n(m.venues), units: n(m.units) }));
    if (!n(s.venues)) return send(res, 400, { ok: false, error: 'Enter the number of venues.' });
    const prev = await getSetting(pool, 'inventory', {}) || {};
    const inv = { ...prev, venues: n(s.venues), units: n(s.units), provinces, markets, asOf: iso(s.asOf), source: String(s.source || 'Manual update').slice(0, 120), mode: prev.mode === 'list' ? 'list+manual' : 'manual', updatedAt: new Date().toISOString() };
    await setSetting(pool, 'inventory', inv);
    return send(res, 200, { ok: true, inventory: inv });
  }
  return send(res, 400, { ok: false, error: 'Unknown action.' });
}
