/* Team accounts: the main account adds, resets, disables and removes them; everyone can change their own password. */
import crypto from 'node:crypto';
import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin, str, hashPassword, checkPassword } from '../_lib/http.mjs';
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const WORDS = 'amber,birch,cedar,coral,delta,ember,fern,frost,harbor,indigo,juniper,lumen,maple,meadow,nova,orchid,pine,quartz,river,sage,slate,spruce,tidal,willow'.split(',');
const tempPassword = () => [0, 1, 2].map(() => WORDS[crypto.randomInt(WORDS.length)]).join('-') + '-' + crypto.randomInt(100, 1000);
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  if (req.method === 'GET') {
    const team = ADM.owner ? (await pool.query('select id, email, name, created_at, last_login, disabled, must_change from og_admins order by created_at')).rows : [];
    return send(res, 200, { ok: true, me: ADM, team });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 4096); } catch { return send(res, 400, { ok: false }); }
  if (b.op === 'password') {
    if (ADM.owner) return send(res, 400, { ok: false, error: 'The main password is set in Vercel (ADMIN_PASSWORD).' });
    const cur = (await pool.query('select pw_hash from og_admins where id=$1', [ADM.uid])).rows[0];
    if (!cur || !checkPassword(String(b.current || ''), cur.pw_hash)) return send(res, 400, { ok: false, error: 'Your current password is incorrect.' });
    const np = String(b.next || '');
    if (np.length < 12) return send(res, 400, { ok: false, error: 'Use at least 12 characters.' });
    await pool.query('update og_admins set pw_hash=$2, must_change=false where id=$1', [ADM.uid, hashPassword(np)]);
    return send(res, 200, { ok: true });
  }
  if (!ADM.owner) return send(res, 403, { ok: false, error: 'Only the main account can manage the team.' });
  const id = +b.id || 0;
  if (b.op === 'add') {
    const email = (str(b.email, 160) || '').toLowerCase(), name = str(b.name, 80);
    if (!EMAIL.test(email)) return send(res, 400, { ok: false, error: 'Enter a valid email.' });
    if ((await pool.query('select 1 from og_admins where email=$1', [email])).rowCount) return send(res, 409, { ok: false, error: 'That person already has an account.' });
    const pw = tempPassword();
    await pool.query('insert into og_admins (email, name, pw_hash) values ($1,$2,$3)', [email, name, hashPassword(pw)]);
    return send(res, 200, { ok: true, password: pw });
  }
  if (b.op === 'reset') { const pw = tempPassword(); const r = await pool.query('update og_admins set pw_hash=$2, must_change=true where id=$1', [id, hashPassword(pw)]); return r.rowCount ? send(res, 200, { ok: true, password: pw }) : send(res, 404, { ok: false }); }
  if (b.op === 'disable' || b.op === 'enable') { await pool.query('update og_admins set disabled=$2 where id=$1', [id, b.op === 'disable']); return send(res, 200, { ok: true }); }
  if (b.op === 'remove') { await pool.query('delete from og_admins where id=$1', [id]); return send(res, 200, { ok: true }); }
  return send(res, 400, { ok: false });
}
