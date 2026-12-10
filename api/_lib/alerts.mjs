/* Chat alerts through an incoming webhook (Slack, Google Chat and others that accept {"text": ...}). */
import { getSetting } from './settings.mjs';
export function validWebhook(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' || x.username || x.password) return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || /^[\d.]+$/.test(h) || h.includes(':') || !h.includes('.') || /\.(local|internal)$/.test(h)) return false;
    return true;
  } catch { return false; }
}
export const maskWebhook = u => { try { const x = new URL(u); return x.host + x.pathname.slice(0, 12) + '…'; } catch { return null; } };
export async function alertSettings(pool) {
  const a = await getSetting(pool, 'alerts', null);
  return a && a.webhook && validWebhook(a.webhook) && a.enabled !== false ? a : null;
}
export async function postAlert(webhook, text) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3500);
  try {
    const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: ctl.signal, redirect: 'error' });
    return { ok: r.ok, status: r.status };
  } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'timed out' : e.message }; }
  finally { clearTimeout(t); }
}
/* plain text only: strip characters chat apps treat as markup or mentions */
export const plain = s => String(s || '').replace(/[<>&*_`~|@#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
export const who = r => plain(r.name) + (r.company ? ' (' + plain(r.company) + ')' : '');
export function siteUrl(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').replace(/[^a-z0-9.:-]/gi, '');
  return host ? 'https://' + host : '';
}
