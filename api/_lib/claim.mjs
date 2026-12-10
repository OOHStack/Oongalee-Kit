/* Giveaway claims: signed claim links and skill-testing questions. */
import crypto from 'node:crypto';
const secret = () => process.env.ADMIN_SESSION_SECRET || 'dev';
const mac = id => crypto.createHmac('sha256', secret()).update('claim:' + id).digest('base64url').slice(0, 18);
export const claimToken = id => id + '.' + mac(id);
export function readClaimToken(t) {
  const [id, m] = String(t || '').split('.'); if (!/^\d+$/.test(id || '') || !m) return null;
  const a = Buffer.from(mac(id)), b = Buffer.from(m);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? +id : null;
}
export const claimLink = (site, id) => `${site}/claim?t=${claimToken(id)}`;
/* a multi-step arithmetic question, answered with the usual order of operations */
export function skillQuestion() {
  const r = (a, b) => a + crypto.randomInt(b - a + 1);
  const a = r(3, 9), b = r(3, 9), c = r(11, 39), d = r(2, 9), e = r(2, 5);
  return { q: `${a} × ${b} + ${c} − ${d} × ${e}`, a: a * b + c - d * e };
}
export const CLAIM_DAYS = 7, ANSWER_SECONDS = 180;
export const PROVINCES = { AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon' };
