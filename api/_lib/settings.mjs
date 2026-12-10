/* settings, rate card and versions */
export const RESERVED = new Set(['api', 'img', 'lib', 'fonts', 'media', 'admin', 'privacy', 'deck', 'tests', 'data', 'index', 'contest-rules', 'favicon']);
export const SLIDE_SLUGS = new Set(['at-a-glance','part-1','partners','occasion','network','audiences','audience-intelligence','part-2','compare','where-it-fits','direct-or-programmatic','part-3','options','mobile-response','interactive','checkout','live-sports','bespoke-creative','social-repurposing','category-ownership','adidas','michelob-ultra','part-4','calendar','sports-calendar','briefs','part-5','planner','how-to-buy','buying-guidelines','measurement','creative-specs','next-steps']);
/* screens that can carry version creative: slide id -> label */
export const SLOTS = { cover: 'Cover device', mobileresp: 'Mobile response', interact: 'Interactive', checkout: 'Checkout', sports: 'Live sports', depth: 'Bespoke creative', social: 'Social repurposing (table)', category: 'Category ownership', briefs: 'Five briefs', creative: 'Creative specs' };
export const SLIDE_IDS = ['cover','glance','intro1','partners','occasion','network','audiences','audintel','intro2','compare','ooh','buymethod','introx','products','mobileresp','interact','checkout','sports','depth','social','category','proof','ultra','intro3','calendar','sportscal','briefs','intro4','planner','buy','guidelines','measure','creative','close'];
export async function getSetting(pool, key, fallback = null) {
  const r = await pool.query('select value from og_settings where key=$1', [key]);
  return r.rows[0] ? r.rows[0].value : fallback;
}
export async function setSetting(pool, key, value) {
  await pool.query(`insert into og_settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, JSON.stringify(value)]);
}
const pos = v => { const n = +v; return v !== '' && v != null && Number.isFinite(n) && n > 0 ? n : null; };
export function cleanRatecard(b = {}) {
  const t = b.thresholds || {};
  return {
    cpm: pos(b.cpm), weeklyRate: pos(b.weeklyRate), premiumNote: b.premiumNote ? String(b.premiumNote).slice(0, 300) : null,
    thresholds: { pilot: pos(t.pilot), national: pos(t.national), custom: pos(t.custom), annual: pos(t.annual) },
    asOf: /^\d{4}-\d{2}-\d{2}$/.test(b.asOf || '') ? b.asOf : null, showInDeck: b.showInDeck !== false
  };
}
export function validSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug) && !RESERVED.has(slug) && !SLIDE_SLUGS.has(slug);
}
export function cleanVersion(b = {}) {
  const c = b.config || {};
  const creatives = {};
  for (const [k, v] of Object.entries(c.creatives || {})) {
    if (!SLOTS[k] || !v || typeof v.url !== 'string') continue;
    if (!/^https:\/\/[a-z0-9.-]+\.(public\.blob\.vercel-storage\.com|blob\.vercel-storage\.com)\//i.test(v.url) && !/^\/(img|media)\//.test(v.url)) continue;
    creatives[k] = { url: v.url.slice(0, 500), type: v.type === 'video' ? 'video' : 'image', name: v.name ? String(v.name).slice(0, 120) : null };
  }
  return {
    slug: String(b.slug || '').toLowerCase(), agency: String(b.agency || '').trim().slice(0, 80), agency_short: String(b.agency_short || '').trim().slice(0, 40) || null,
    client: (c.kind === 'direct' ? '' : String(b.client || '').trim().slice(0, 80)) || null, category: String(b.category || '').trim().slice(0, 20) || null, enabled: b.enabled !== false,
    config: { hidden: (Array.isArray(c.hidden) ? c.hidden : []).filter(x => SLIDE_IDS.includes(x) && x !== 'cover'), ratecard: c.ratecard ? { cpm: pos(c.ratecard.cpm), weeklyRate: pos(c.ratecard.weeklyRate) } : {}, creatives,
      budget: pos(c.budget), notes: c.notes ? String(c.notes).slice(0, 500) : null,
      expires: /^\d{4}-\d{2}-\d{2}$/.test(c.expires || '') ? c.expires : null, hideRates: !!c.hideRates, kind: c.kind === 'direct' ? 'direct' : 'agency' }
  };
}

/* today's date in Toronto, YYYY-MM-DD */
export const todayTO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const isExpired = cfg => !!(cfg && cfg.expires && todayTO() > cfg.expires);

/* where briefs and questions go, and the privacy contact: set in Admin → Settings → Team inbox (or the CONTACT_EMAIL environment variable) */
export const DEFAULT_CONTACT = String(process.env.CONTACT_EMAIL || '').trim().toLowerCase();
export async function contactEmail(pool) { const c = pool ? await getSetting(pool, 'contact', null).catch(() => null) : null; return (c && c.email) || DEFAULT_CONTACT || ''; }
