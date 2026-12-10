import crypto from 'node:crypto';
export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
/* body as JSON with a size cap; works whether or not the platform already parsed it */
export async function readJson(req, limit = 64 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') { if (req.body.length > limit) throw httpErr(413, 'too large'); return JSON.parse(req.body || '{}'); }
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw httpErr(413, 'too large'); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}
export const httpErr = (status, message) => Object.assign(new Error(message), { status });
export function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
const secret = () => process.env.ADMIN_SESSION_SECRET || '';
const sign = s => crypto.createHmac('sha256', secret()).update(s).digest('base64url');
/* session token: "expiry.userId.signature" (userId 0 = the main account); older "expiry.signature" tokens count as the main account */
export function makeToken(days = 7, uid = 0) { const exp = Date.now() + days * 864e5; const s = exp + '.' + (+uid || 0); return s + '.' + sign(s); }
export function tokenUser(t) {
  if (!secret() || !t || typeof t !== 'string') return null;
  const parts = t.split('.');
  const [exp, uid, mac] = parts.length === 3 ? parts : [parts[0], null, parts[1]];
  if (!exp || !mac || !(+exp > Date.now())) return null;
  const a = Buffer.from(sign(uid == null ? exp : exp + '.' + uid)), b = Buffer.from(mac);
  if (!(a.length === b.length && crypto.timingSafeEqual(a, b))) return null;
  return { uid: uid == null ? 0 : +uid || 0 };
}
export const validToken = t => !!tokenUser(t);
export function isAdmin(req) { return validToken(cookies(req).og_admin); }
/* who is signed in, or null; team accounts that were disabled or removed are refused at once */
export async function requireAdmin(req) {
  const u = tokenUser(cookies(req).og_admin);
  if (!u) return null;
  if (!u.uid) return { uid: 0, name: process.env.ADMIN_NAME || 'Main account', owner: true };
  const { db } = await import('./db.mjs');
  const pool = await db().catch(() => null); if (!pool) return null;
  const r = (await pool.query('select id, name, email, disabled from og_admins where id=$1', [u.uid])).rows[0];
  return r && !r.disabled ? { uid: +r.id, name: r.name || r.email, email: r.email, owner: false } : null;
}
/* passwords for team accounts: scrypt with a per-user salt */
export function hashPassword(pw) { const salt = crypto.randomBytes(16).toString('base64url'); return 'scrypt$' + salt + '$' + crypto.scryptSync(String(pw), salt, 32).toString('base64url'); }
export function checkPassword(pw, stored) {
  const [k, salt, h] = String(stored || '').split('$'); if (k !== 'scrypt' || !salt || !h) return false;
  const a = crypto.scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'base64url');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
export const isSecure = req => (req.headers['x-forwarded-proto'] || '').includes('https');
/* only accept writes from the deck's own origin */
export function sameOrigin(req) {
  const o = req.headers.origin; if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
export const str = (v, n = 200) => (v == null ? null : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) || null);
