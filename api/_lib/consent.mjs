/* Anti-spam (CASL) helpers: who can be emailed, on what basis, until when; and signed unsubscribe links. */
import crypto from 'node:crypto';
import { getSetting } from './settings.mjs';
export const BASES = { express: 'Express (they agreed)', ebr_purchase: 'Purchase or contract (2 yrs)', ebr_inquiry: 'Inquiry (6 months)', published: 'Published business email', none: 'None yet' };
const secret = () => process.env.ADMIN_SESSION_SECRET || 'dev';
const mac = id => crypto.createHmac('sha256', secret()).update('unsub:' + id).digest('base64url').slice(0, 18);
export const unsubToken = id => id + '.' + mac(id);
export function readUnsubToken(t) {
  const [id, m] = String(t || '').split('.'); if (!/^\d+$/.test(id || '') || !m) return null;
  const a = Buffer.from(mac(id)), b = Buffer.from(m);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? +id : null;
}
export const unsubLink = (site, id) => `${site}/unsubscribe?t=${unsubToken(id)}`;
const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
/* p: a person row with unsubscribed_at, consent_basis, consent_date, plus `consent` (ticked the box at sign-up) and `consent_at` */
export function emailStatus(p, today = new Date().toISOString().slice(0, 10)) {
  if (p.unsubscribed_at) return { ok: false, code: 'unsubscribed', label: 'Unsubscribed', since: String(p.unsubscribed_at).slice(0, 10) };
  if (p.consent) return { ok: true, code: 'express', label: 'Express consent', since: p.consent_at ? new Date(p.consent_at).toISOString().slice(0, 10) : null };
  const b = p.consent_basis, d = p.consent_date;
  if (b === 'express') return { ok: true, code: 'express', label: 'Express consent', since: d || null };
  if (b === 'published') return { ok: true, code: 'implied', label: 'Implied: published email', since: d || null };
  if ((b === 'ebr_purchase' || b === 'ebr_inquiry') && d) {
    const until = addMonths(d, b === 'ebr_purchase' ? 24 : 6);
    return until >= today ? { ok: true, code: 'implied', label: 'Implied until ' + until, until } : { ok: false, code: 'expired', label: 'Implied consent expired ' + until, until };
  }
  if (b === 'ebr_purchase' || b === 'ebr_inquiry') return { ok: false, code: 'unknown', label: 'Add the date to start the clock' };
  return { ok: false, code: 'unknown', label: 'No basis recorded' };
}
export async function sender(pool) { const s = pool ? await getSetting(pool, 'sender', null).catch(() => null) : null; return { name: (s && s.name) || '', address: (s && s.address) || '' }; }
