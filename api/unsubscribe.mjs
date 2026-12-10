/* One-click unsubscribe from Oongalee emails. GET shows a confirm button (so email scanners that open links don't unsubscribe anyone); POST does it. */
import { db } from './_lib/db.mjs';
import { readUnsubToken, sender } from './_lib/consent.mjs';
import { hashEmail, logPrivacy } from './_lib/erase.mjs';
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mask = e => { const [u, d] = String(e || '').split('@'); return u && d ? u[0] + '•••@' + d : ''; };
function page(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${h(title)} · Oongalee</title>
<style>@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-400-normal.woff2) format('woff2');font-weight:400}@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-600-normal.woff2) format('woff2');font-weight:600}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F4EFF7;color:#271A35;font:16px/1.55 Poppins,system-ui,sans-serif;padding:24px}main{max-width:460px;background:#fff;border-radius:18px;padding:30px;box-shadow:0 20px 60px rgba(39,26,53,.12)}
img{height:30px}h1{font-size:24px;margin:18px 0 8px}p{color:#3B2C49}button{font:inherit;font-weight:600;background:#70359B;color:#fff;border:0;border-radius:99px;padding:11px 22px;cursor:pointer}button:focus-visible{outline:2px solid #271A35;outline-offset:3px}.s{font-size:13px;color:#63516F}a{color:#70359B}</style></head>
<body><main><img src="/img/logo-plum.png" alt="Oongalee">${body}</main></body></html>`;
}
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const u = new URL(req.url, 'http://x');
  let t = u.searchParams.get('t');
  if (req.method === 'POST') { const chunks = []; for await (const c of req) { chunks.push(c); if (chunks.length > 20) break; } t = new URLSearchParams(Buffer.concat(chunks).toString('utf8')).get('t') || t; }
  const id = readUnsubToken(t);
  const pool = await db().catch(() => null);
  const S = await sender(pool), who = S.name || 'Oongalee', foot = `<p class="s">${h(who)}${S.address ? ' · ' + h(S.address) : ''} · <a href="/privacy">Privacy</a></p>`;
  if (!id || !pool) { res.statusCode = id ? 503 : 404; return res.end(page('Link not valid', `<h1>This link isn’t valid</h1><p>It may have been copied incompletely. Reply to the email you received with “unsubscribe” and we’ll take care of it.</p>${foot}`)); }
  const p = (await pool.query('select id, email, unsubscribed_at from og_people where id=$1', [id])).rows[0];
  if (!p) { res.statusCode = 404; return res.end(page('Not found', `<h1>You’re not on our list</h1><p>We don’t hold any details for this link, so there’s nothing to unsubscribe from.</p>${foot}`)); }
  if (req.method === 'POST') {
    if (!p.unsubscribed_at) {
      await pool.query('update og_people set unsubscribed_at=now(), updated_at=now() where id=$1', [id]);
      await pool.query('update og_leads set consent_contact=false where person_id=$1', [id]);
      await logPrivacy(pool, 'unsubscribed', hashEmail(p.email) || 'person:' + id, 'by the person, from an email link');
    }
    return res.end(page('Unsubscribed', `<h1>You’re unsubscribed</h1><p>${h(who)} won’t send further marketing emails to ${h(mask(p.email)) || 'you'}. If this was a mistake, sign up again in the deck and tick the box to hear from us.</p>${foot}`));
  }
  if (p.unsubscribed_at) return res.end(page('Already unsubscribed', `<h1>You’re already unsubscribed</h1><p>${h(who)} won’t send further marketing emails to ${h(mask(p.email)) || 'you'}.</p>${foot}`));
  return res.end(page('Unsubscribe', `<h1>Unsubscribe from ${h(who)} emails</h1><p>This stops marketing emails to ${h(mask(p.email)) || 'this address'}, including personal links to the deck.</p>
<form method="post" action="/unsubscribe"><input type="hidden" name="t" value="${h(t)}"><button type="submit">Unsubscribe</button></form>${foot}`));
}
