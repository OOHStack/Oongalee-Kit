/* Inventory: normalise uploaded venue rows, place them on the deck map, and summarise by province and market. */
import CITIES from './cities.mjs';
export const PROVINCES = { AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon' };
const PNAME = Object.fromEntries(Object.entries(PROVINCES).map(([k, v]) => [v.toLowerCase(), k]));
Object.assign(PNAME, { 'québec': 'QC', 'pei': 'PE', 'p.e.i.': 'PE', 'newfoundland': 'NL', 'nfld': 'NL', 'b.c.': 'BC', 'alta': 'AB', 'sask': 'SK', 'man': 'MB', 'ont': 'ON', 'que': 'QC', 'pq': 'QC' });
export function prov(v) {
  if (v == null) return null; const s = String(v).trim(); if (!s) return null;
  const up = s.toUpperCase(); if (PROVINCES[up]) return up;
  return PNAME[s.toLowerCase().replace(/\.$/, '')] || null;
}
/* metro markets, as the deck groups them (nearest within 46 km) */
export const METROS = {'Edmonton':[53.546,-113.49],'Calgary':[51.045,-114.07],'Greater Toronto':[43.70,-79.42],'Vancouver':[49.25,-123.0],'Hamilton–Niagara':[43.2,-79.6],'Winnipeg':[49.895,-97.14],'Ottawa–Gatineau':[45.42,-75.70],'Montréal':[45.55,-73.6],'Saskatoon':[52.13,-106.67],'Regina':[50.45,-104.6]};
const km = (a, b) => { const r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
export function metroOf(lat, lon) { let m = null, b = 46; for (const [k, c] of Object.entries(METROS)) { const d = km(c, [lat, lon]); if (d < b) { b = d; m = k; } } return m; }
/* Lambert conformal conic fitted to the deck's map (error under 0.06 units) */
const P = { n: 0.9007450595160101, F: 1.766832833629432, rho0: 0.4820999724865417, cx: [1191.5354497780252, -77.5154090874895, 463.6509617626449], cy: [-77.54703185753432, -1191.5820932163422, 497.0451255964964] };
export function project(lat, lon) {
  const r = Math.PI / 180, rho = P.F / Math.tan(Math.PI / 4 + lat * r / 2) ** P.n, t = P.n * (lon + 91.86666) * r;
  const X = rho * Math.sin(t), Y = P.rho0 - rho * Math.cos(t);
  return [+(P.cx[0] * X + P.cx[1] * Y + P.cx[2]).toFixed(1), +(P.cy[0] * X + P.cy[1] * Y + P.cy[2]).toFixed(1)];
}
const s = (v, n = 120) => (v == null ? null : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) || null);
const numOr = (v, d = null) => { if (v == null || v === '') return d; const n = +String(v).replace(/[, $]/g, ''); return Number.isFinite(n) ? n : d; };
/* rows: [{name, partner, address, city, province, market, units, lat, lon, status}] */
export function normalise(rows) {
  const venues = [], issues = [];
  (rows || []).slice(0, 5000).forEach((r, i) => {
    if (!r || typeof r !== 'object') return;
    const v = { name: s(r.name), partner: s(r.partner, 80), address: s(r.address, 160), city: s(r.city, 80), province: prov(r.province), market: s(r.market, 80), units: Math.max(0, Math.round(numOr(r.units, 0))), lat: numOr(r.lat), lon: numOr(r.lon), status: s(r.status, 40) };
    if (!v.name && !v.city && !v.address) return;
    if (v.status && /closed|inactive|removed|pending|uninstall/i.test(v.status)) v.inactive = true;
    if (!(v.lat >= 41 && v.lat <= 84 && v.lon >= -142 && v.lon <= -52)) { v.lat = null; v.lon = null; }
    if (v.lat == null && v.city && v.province) { const c = CITIES[v.city.toLowerCase() + '|' + v.province]; if (c) { v.lat = c[0]; v.lon = c[1]; v.geo = 'city'; } }
    if (!v.province) issues.push({ row: i + 2, issue: 'Province missing or not recognised' });
    if (v.lat == null) issues.push({ row: i + 2, issue: 'Not placed on the map (no coordinates and city not in the lookup)' });
    if (!v.units) issues.push({ row: i + 2, issue: 'No tabletop units' });
    venues.push(v);
  });
  return { venues, issues };
}
export function summarise(venues) {
  const act = venues.filter(v => !v.inactive);
  const provinces = {}, markets = {};
  for (const v of act) {
    const p = v.province || '??'; provinces[p] = provinces[p] || { venues: 0, units: 0 }; provinces[p].venues++; provinces[p].units += v.units || 0;
    const m = v.market || (v.lat != null ? metroOf(v.lat, v.lon) : null);
    if (m) { markets[m] = markets[m] || { venues: 0, units: 0, province: v.province }; markets[m].venues++; markets[m].units += v.units || 0; }
  }
  return { venues: act.length, units: act.reduce((a, v) => a + (v.units || 0), 0), provinces,
    markets: Object.entries(markets).map(([market, x]) => ({ market, ...x })).sort((a, b) => b.venues - a.venues), mapped: act.filter(v => v.lat != null).length };
}
export function points(venues) {
  return venues.filter(v => !v.inactive && v.lat != null).map(v => { const [x, y] = project(v.lat, v.lon); return { lat: v.lat, lon: v.lon, p: v.province || '', c: v.city || '', x, y }; });
}
