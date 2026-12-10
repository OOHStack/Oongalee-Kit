import { db } from '../_lib/db.mjs';
import { send, requireAdmin } from '../_lib/http.mjs';
import { filters, SESS } from '../_lib/filters.mjs';
const csv = rows => {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = v => { if (v == null) return ''; let s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n');
};
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, 'Sign in required.');
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, 'Database not connected.');
  const f = filters(req), type = f.u.searchParams.get('type');
  let rows;
  if (type === 'leads') rows = (await pool.query(`select l.*, (select count(*) from og_sessions s where s.vid=l.vid) sessions, (select sum(duration_ms) from og_sessions s where s.vid=l.vid) total_ms from og_leads l order by created_at desc`)).rows;
  else if (type === 'sessions') rows = (await pool.query(`select s.* from og_sessions s where ${SESS} order by started_at desc`, f.params)).rows;
  else rows = (await pool.query(`select e.id, e.ts, e.sid, e.vid, e.name, e.slide, e.idx, e.label, e.value, e.num from og_events e join og_sessions s on s.sid=e.sid where ${SESS} order by e.ts desc limit 100000`, f.params)).rows;
  return send(res, 200, csv(rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="oongalee-${type || 'events'}.csv"` });
}
