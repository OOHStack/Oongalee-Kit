/* Serves the deck with live data: inventory, rate card and (for /:version/...) the account-specific version: an agency (with an optional client) or a brand buying direct. */
import fs from 'node:fs';
import path from 'node:path';
import { db } from './_lib/db.mjs';
import { points } from './_lib/inventory.mjs';
import { getSetting, validSlug, isExpired, contactEmail, DEFAULT_CONTACT } from './_lib/settings.mjs';
import { privacyPage } from './_lib/privacy-page.mjs';
import { siteUrl } from './_lib/alerts.mjs';
import { sender as senderOf } from './_lib/consent.mjs';
import { giveawaySettings, rulesPage, DEFAULTS as GDEF } from './_lib/giveaway.mjs';
let TPL = null;
const tpl = () => TPL || (TPL = fs.readFileSync(path.join(process.cwd(), 'deck.html'), 'utf8'));
const safe = s => String(s || '').replace(/['`]/g, '’').replace(/[<>"\\$]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
/* exact phrases in the template that name the account (an agency, or a brand buying direct) */
function swaps(v) {
  const common = [['<input name="agency" value="Talon Canada"', '<input name="agency" value=""']];
  if (!v) return [
    ['<p class="kick">Prepared for Talon Canada</p>', '<p class="kick">Prepared for agencies and brands</p>'],
    ['Oongalee × Talon Canada', 'Oongalee planning and buying guide'],
    ['Part four · Built for Talon', 'Part four · Built for your brands'], ['Built for Talon', 'Built for your brands'],
    ['Talon account planning', 'Brief ideas'], ["Advertisers from Talon's published credits. Concepts for discussion.", 'Concepts for discussion.'],
    ...common, ['<title>Oongalee Planner</title>', '<title>Oongalee · Planning and buying guide</title>']];
  const A = safe(v.agency), S = safe(v.agencyShort || v.agency), C = safe(v.client), direct = v.kind === 'direct';
  const talon = !direct && /^talon/i.test(S);
  if (direct) return [
    ['<p class="kick">Prepared for Talon Canada</p>', `<p class="kick">Prepared for ${A}</p>`],
    ['Oongalee × Talon Canada', 'Oongalee × ' + A],
    ['Part four · Built for Talon', 'Part four · Built for ' + S], ['Built for Talon', 'Built for ' + S],
    ['Talon account planning', S + ' planning'], ["Advertisers from Talon's published credits. Concepts for discussion.", 'Concepts for discussion.'],
    ...common, ['<input name="client" required>', `<input name="client" required value="${A}">`], ['<title>Oongalee Planner</title>', `<title>Oongalee × ${A}</title>`]];
  return [
    ['<p class="kick">Prepared for Talon Canada</p>', `<p class="kick">Prepared for ${A}${C ? ' · ' + C : ''}</p>`],
    ['Oongalee × Talon Canada', 'Oongalee × ' + A],
    ['Part four · Built for Talon', 'Part four · Built for ' + S], ['Built for Talon', 'Built for ' + S],
    ['Talon account planning', S + ' account planning'],
    ["Advertisers from Talon's published credits. Concepts for discussion.", talon ? "Advertisers from Talon's published credits. Concepts for discussion." : 'Concepts for discussion.'],
    ['<input name="agency" value="Talon Canada"', `<input name="agency" value="${A}"`], ...(C ? [['<input name="client" required>', `<input name="client" required value="${C}">`]] : []),
    ['<title>Oongalee Planner</title>', `<title>Oongalee × ${A}</title>`]];
}
const page404 = (expired) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link not active · Oongalee</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#271A35;color:#fff;font:16px/1.5 system-ui,sans-serif;padding:24px}div{max-width:420px;text-align:center}img{height:40px;margin-bottom:18px}a{color:#C7A6EF}</style></head>
<body><div><img src="/img/logo.png" alt="Oongalee"><h1 style="font-size:24px">${expired ? 'This link has expired' : 'This link isn’t active'}</h1><p>${expired ? 'The version of the deck you were sent has reached its end date. Ask your Oongalee representative for a current link, or view the general deck.' : 'The version of the deck you were sent may have been retired. You can still view the general deck.'}</p><p><a href="/">Open the Oongalee deck</a></p></div></body></html>`;
export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const vslug = (u.searchParams.get('v') || '').toLowerCase();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const data = { base: '', inventory: null, ratecard: null, version: null, giveaway: null, contact: DEFAULT_CONTACT };
  const pool = await db().catch(e => { console.error('render db', e.message); return null; });
  if (u.searchParams.get('page') === 'privacy') {
    const c = pool ? await contactEmail(pool).catch(() => DEFAULT_CONTACT) : DEFAULT_CONTACT;
    res.statusCode = 200; res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return res.end(privacyPage(c, pool ? await senderOf(pool).catch(() => ({})) : {}));
  }
  if (u.searchParams.get('page') === 'rules') {
    const g = pool ? await giveawaySettings(pool).catch(() => GDEF) : GDEF;
    res.statusCode = 200; res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return res.end(rulesPage(g));
  }
  if (pool) {
    try {
      const [inv, rc] = await Promise.all([getSetting(pool, 'inventory', null), getSetting(pool, 'ratecard', null)]);
      if (inv) {
        data.inventory = { venues: inv.venues, units: inv.units, asOf: inv.asOf, provinces: inv.provinces || {}, markets: inv.markets || [] };
        if (String(inv.mode || '').startsWith('list')) {
          const rows = (await pool.query(`select lat, lon, province, city from og_venues where lat is not null and coalesce(status,'') !~* '(closed|inactive|removed|pending|uninstall)' limit 5000`)).rows;
          data.inventory.points = points(rows.map(r => ({ lat: r.lat, lon: r.lon, province: r.province, city: r.city })));
        }
      }
      data.contact = await contactEmail(pool);
      data.sender = await senderOf(pool);
      const g = await giveawaySettings(pool);
      if (g.enabled && g.sponsor && g.contact) data.giveaway = { prize: g.prize, value: +g.prizeValue || 0, examples: g.prizeExamples || '', minMinutes: g.minMinutes, rulesUrl: '/contest-rules' };
      else if (g.thanksOn) data.thanks = { examples: g.thanksExamples || '' };
      if (rc && rc.showInDeck !== false) data.ratecard = { cpm: rc.cpm, weeklyRate: rc.weeklyRate, thresholds: rc.thresholds || {}, asOf: rc.asOf, premiumNote: rc.premiumNote };
      if (vslug) {
        const r = validSlug(vslug) ? (await pool.query('select * from og_versions where slug=$1 and enabled', [vslug])).rows[0] : null;
        if (!r) { res.statusCode = 404; res.setHeader('Cache-Control', 'no-store'); return res.end(page404()); }
        const c = r.config || {};
        if (isExpired(c)) { res.statusCode = 410; res.setHeader('Cache-Control', 'no-store'); return res.end(page404(true)); }
        const direct = c.kind === 'direct';
        data.version = { slug: r.slug, kind: direct ? 'direct' : 'agency', agency: r.agency, agencyShort: r.agency_short || r.agency, client: direct ? r.agency : r.client, category: r.category, creatives: c.creatives || {}, hidden: c.hidden || [], budget: c.budget || null };
        data.base = '/' + r.slug;
        const o = c.ratecard || {};
        if (c.hideRates) data.ratecard = data.ratecard ? { thresholds: data.ratecard.thresholds || {}, hidden: true } : null;
        else if (o.cpm || o.weeklyRate) data.ratecard = Object.assign({ thresholds: {} }, data.ratecard || {}, { cpm: o.cpm || (data.ratecard && data.ratecard.cpm) || null, weeklyRate: o.weeklyRate || (data.ratecard && data.ratecard.weeklyRate) || null, custom: true });
      }
      /* the general deck is public: it never carries the CPM or package rate, only the investment tiers */
      if (!data.version && data.ratecard) data.ratecard = { thresholds: data.ratecard.thresholds || {}, hidden: true };
    } catch (e) { console.error('render data', e.message); }
  } else if (vslug) { res.statusCode = 503; res.setHeader('Cache-Control', 'no-store'); return res.end(page404()); }
  let html = tpl();
  for (const [a, b] of swaps(data.version)) html = html.split(a).join(b);
  if (data.version && data.version.hidden.length) {
    const hide = new Set(data.version.hidden);
    html = html.replace(/<section class="page" id="([a-z0-9]+)"/g, (m, id) => hide.has(id) ? m + ' hidden' : m);
  }
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  /* link previews for email, Slack, LinkedIn and messages */
  const at = (s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const V = data.version, site = siteUrl(req) || 'https://oongalee-kit.vercel.app';
  const ogTitle = V ? `Oongalee × ${V.kind === 'direct' ? V.agency : V.agency + (V.client ? ' · ' + V.client : '')}` : 'Oongalee · Planning and buying guide';
  const ogDesc = V ? `Prepared for ${V.agency}${V.kind !== 'direct' && V.client ? ' and ' + V.client : ''}. Plan, price and build tabletop screen campaigns in restaurants and bars across Canada.` : 'Tabletop screens in restaurants and bars across Canada. Plan, price and build campaigns, for agencies and brands.';
  const meta = `<meta name="description" content="${at(ogDesc)}">\n<meta property="og:type" content="website">\n<meta property="og:site_name" content="Oongalee">\n<meta property="og:title" content="${at(ogTitle)}">\n<meta property="og:description" content="${at(ogDesc)}">\n<meta property="og:url" content="${at(site + (data.base || '/'))}">\n<meta property="og:image" content="${at(site)}/img/og.jpg">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:alt" content="An Oongalee tabletop screen on a restaurant table">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${at(ogTitle)}">\n<meta name="twitter:description" content="${at(ogDesc)}">\n<meta name="twitter:image" content="${at(site)}/img/og.jpg">`;
  html = html.replace('<head>', '<head>\n<base href="/">\n' + meta).replace('<script src="lib/gsap.min.js"></script>', `<script>window.OG_DATA=${json};</script>\n<script src="lib/gsap.min.js"></script>`);
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  res.statusCode = 200;
  return res.end(html);
}
