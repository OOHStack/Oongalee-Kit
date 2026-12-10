/* Receives batched usage events from the deck. Stores no IP address. */
import { db } from './_lib/db.mjs';
import { send, readJson, sameOrigin, str, cookies } from './_lib/http.mjs';
import { alertSettings, postAlert, who, plain, siteUrl } from './_lib/alerts.mjs';
import { personScope } from './_lib/person.mjs';
const ID = /^[a-z0-9-]{8,40}$/i, NAME = /^[a-z][a-z0-9_]{1,31}$/;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headlesschrome|lighthouse|pingdom|monitor/i;
function ua(s = '') {
  const device = /ipad|tablet/i.test(s) ? 'tablet' : /mobi|iphone|android/i.test(s) ? 'mobile' : 'desktop';
  const os = /windows/i.test(s) ? 'Windows' : /iphone|ipad|ios/i.test(s) ? 'iOS' : /mac os/i.test(s) ? 'macOS' : /android/i.test(s) ? 'Android' : /linux/i.test(s) ? 'Linux' : 'Other';
  const browser = /edg\//i.test(s) ? 'Edge' : /chrome|crios/i.test(s) ? 'Chrome' : /firefox|fxios/i.test(s) ? 'Firefox' : /safari/i.test(s) ? 'Safari' : 'Other';
  return { device, os, browser };
}
const hdr = (req, k) => { const v = req.headers[k]; if (!v) return null; try { return decodeURIComponent(String(v)).slice(0, 80); } catch { return String(v).slice(0, 80); } };
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  const agent = req.headers['user-agent'] || '';
  if (BOT.test(agent) && !process.env.OG_ALLOW_HEADLESS) return send(res, 202, { ok: true, skipped: 'bot' });
  let body;
  try { body = await readJson(req, 96 * 1024); } catch (e) { return send(res, e.status || 400, { ok: false }); }
  const { vid, sid } = body || {};
  if (!ID.test(vid || '') || !ID.test(sid || '')) return send(res, 400, { ok: false, error: 'ids' });
  const events = Array.isArray(body.events) ? body.events.slice(0, 150) : [];
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'storage not configured' });
  const internal = !!body.internal || cookies(req).og_internal === '1';
  const c = body.ctx || {};
  const u = ua(agent);
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`insert into og_visitors (vid, ref, internal) values ($1,$2,$3)
      on conflict (vid) do update set last_seen = now(), ref = coalesce(og_visitors.ref, excluded.ref), internal = og_visitors.internal or excluded.internal`, [vid, str(body.ref, 80), internal]);
    const sess = (await client.query(`insert into og_sessions (sid, vid, ref, utm_source, utm_medium, utm_campaign, utm_content, referrer_host, landing_slide, device, os, browser, viewport, lang, tz, country, region, city, duration_ms, max_index, internal, version)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
      on conflict (sid) do update set last_at = now(), duration_ms = greatest(og_sessions.duration_ms, excluded.duration_ms),
        max_index = greatest(og_sessions.max_index, excluded.max_index), internal = og_sessions.internal or excluded.internal
      returning internal, ref, version, city, region, device, started_at`,
      [sid, vid, str(body.ref, 80), str(c.utm_source, 80), str(c.utm_medium, 80), str(c.utm_campaign, 120), str(c.utm_content, 120), str(c.referrer, 120), str(c.landing, 40),
       u.device, u.os, u.browser, str(c.viewport, 20), str(c.lang, 20), str(c.tz, 40),
       hdr(req, 'x-vercel-ip-country'), hdr(req, 'x-vercel-ip-country-region'), hdr(req, 'x-vercel-ip-city'),
       Math.max(0, Math.min(864e5, Math.round(+body.duration || 0))), Math.max(0, Math.min(500, Math.round(+body.maxIndex || 0))), internal, /^[a-z0-9-]{1,40}$/.test(body.version || '') ? body.version : null])).rows[0];
    const rows = [];
    for (const e of events) {
      if (!e || !NAME.test(e.n || '')) continue;
      const ts = +e.t > 1.5e12 && +e.t < Date.now() + 864e5 ? new Date(+e.t) : new Date();
      let data = null;
      if (e.d && typeof e.d === 'object') { const j = JSON.stringify(e.d); if (j.length <= 2000) data = j; }
      rows.push([sid, vid, ts, e.n, str(e.s, 40), Number.isFinite(+e.i) ? Math.round(+e.i) : null, str(e.l, 160), str(e.v, 200), Number.isFinite(+e.x) ? +e.x : null, data]);
    }
    if (rows.length) {
      const vals = [], params = [];
      rows.forEach((r, i) => { vals.push(`(${r.map((_, j) => '$' + (i * 10 + j + 1)).join(',')})`); params.push(...r); });
      await client.query(`insert into og_events (sid, vid, ts, name, slide, idx, label, value, num, data) values ${vals.join(',')}`, params);
    }
    await client.query('commit');
    if (sess && sess.ref && !sess.internal) await recipientAlerts(pool, req, sid, sess, rows).catch(e => console.error('alert', e.message));
    if (sess && !sess.internal) await returnAlert(pool, req, sid, vid, sess).catch(e => console.error('return alert', e.message));
    return send(res, 200, { ok: true, n: rows.length });
  } catch (e) {
    await client.query('rollback').catch(() => {});
    console.error('collect', e.message);
    return send(res, 500, { ok: false });
  } finally { client.release(); }
}

/* Open and planner alerts for tracked recipients. Each fires at most once per session. */
async function recipientAlerts(pool, req, sid, sess, rows) {
  const a = await alertSettings(pool);
  if (!a || (!a.onOpen && !a.onPlanner)) return;
  const rec = (await pool.query('select r.*, p.unsubscribed_at from og_recipients r left join og_people p on p.id = r.person_id where r.token=$1', [sess.ref])).rows[0];
  if (!rec || rec.unsubscribed_at) return;
  const admin = siteUrl(req) + '/admin#rcpV';
  const where = [sess.city, sess.region].filter(Boolean).map(plain).join(', ');
  if (a.onOpen) {
    const claim = await pool.query('update og_sessions set alerted=true where sid=$1 and not alerted returning sid', [sid]);
    if (claim.rowCount) {
      const n = (await pool.query('select count(*)::int n from og_sessions where ref=$1 and not internal', [rec.token])).rows[0].n;
      await postAlert(a.webhook, `${who(rec)} opened the Oongalee deck${sess.version ? ' (/' + plain(sess.version) + ')' : ''}. ${n > 1 ? 'Visit ' + n : 'First visit'}${where ? ' · ' + where : ''}${sess.device ? ' · ' + plain(sess.device) : ''}. ${admin}`);
    }
  }
  if (a.onPlanner && rows.some(r => /^planner_(change|scenario|full|advanced|copy|download)$/.test(r[3]))) {
    const claim = await pool.query('update og_sessions set alerted_plan=true where sid=$1 and not alerted_plan returning sid', [sid]);
    if (claim.rowCount) await postAlert(a.webhook, `${who(rec)} is building a plan in the Oongalee planner right now. ${admin}`);
  }
}

/* Someone who signed up comes back for a new visit (on any device tied to their email). Once per visit; a personal-link alert for the same visit takes its place. */
const since = ms => { const d = Math.round(ms / 864e5); if (d < 1) { const h = Math.round(ms / 36e5); return h <= 1 ? 'within the last hour' : h + ' hours ago'; } if (d < 14) return d === 1 ? 'yesterday' : d + ' days ago'; if (d < 60) return Math.round(d / 7) + ' weeks ago'; return Math.round(d / 30) + ' months ago'; };
async function returnAlert(pool, req, sid, vid, sess) {
  const a = await alertSettings(pool);
  if (!a || a.onLeadReturn === false) return;
  const P = await personScope(pool, { vid });
  if (!P.leadIds.length) return;
  if (P.personId && (await pool.query('select 1 from og_people where id=$1 and unsubscribed_at is not null', [P.personId])).rowCount) return;
  const rows = (await pool.query(`select coalesce(p.name, l.name) name, coalesce(p.company, l.company) company, l.created_at from og_leads l left join og_people p on p.id = l.person_id where l.id = any($1) order by l.created_at`, [P.leadIds])).rows;
  if (!rows.length || new Date(rows[0].created_at) >= new Date(sess.started_at)) return;
  const claim = await pool.query('update og_sessions set alerted=true where sid=$1 and not alerted returning sid', [sid]);
  if (!claim.rowCount) return;
  const prev = (await pool.query(`select count(*)::int n, max(last_at) last from og_sessions where (vid = any($1) or ref = any($2)) and not internal and sid <> $3`, [P.vids, P.tokens, sid])).rows[0];
  const latest = rows[rows.length - 1], where = [sess.city, sess.region].filter(Boolean).map(plain).join(', ');
  const signed = new Date(rows[0].created_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Toronto' });
  await postAlert(a.webhook, `${who(latest)} is back in the Oongalee deck${sess.version ? ' (/' + plain(sess.version) + ')' : ''}. Visit ${prev.n + 1}${prev.last ? ', last here ' + since(Date.now() - new Date(prev.last)) : ''}. Signed up ${signed}${where ? ' · ' + where : ''}${sess.device ? ' · ' + plain(sess.device) : ''}. ${siteUrl(req)}/admin`);
}
