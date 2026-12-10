/* Sign in: the main account with the main password, or a team account with email and password. */
import { send, readJson, safeEqual, makeToken, isSecure, sameOrigin, checkPassword } from '../_lib/http.mjs';
import { db } from '../_lib/db.mjs';
const tries = new Map();
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  const pw = process.env.ADMIN_PASSWORD, sec = process.env.ADMIN_SESSION_SECRET;
  if (!pw || !sec) return send(res, 503, { ok: false, error: 'Admin access is not configured.' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const t = tries.get(ip) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 15 * 60e3) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 10) return send(res, 429, { ok: false, error: 'Too many attempts. Try again in 15 minutes.' });
  let b; try { b = await readJson(req, 2048); } catch { return send(res, 400, { ok: false }); }
  await new Promise(r => setTimeout(r, 350));
  const email = typeof b?.email === 'string' ? b.email.trim().toLowerCase() : '', password = typeof b?.password === 'string' ? b.password : '';
  let uid = null;
  if (!email) { if (password && safeEqual(password, pw)) uid = 0; }
  else {
    const pool = await db().catch(() => null);
    const u = pool ? (await pool.query('select id, pw_hash, disabled from og_admins where email=$1', [email])).rows[0] : null;
    if (u && !u.disabled && checkPassword(password, u.pw_hash)) { uid = +u.id; await pool.query('update og_admins set last_login=now() where id=$1', [uid]); }
  }
  if (uid == null) { t.n++; tries.set(ip, t); return send(res, 401, { ok: false, error: email ? 'Incorrect email or password.' : 'Incorrect password.' }); }
  tries.delete(ip);
  const sec2 = isSecure(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', [
    `og_admin=${makeToken(7, uid)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${7 * 86400}${sec2}`,
    `og_internal=1; Path=/; SameSite=Lax; Max-Age=${365 * 86400}${sec2}`
  ]);
  return send(res, 200, { ok: true });
}
