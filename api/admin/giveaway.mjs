/* Monthly giveaway: settings, eligible entries, the draw, and the winners tracker. */
import crypto from 'node:crypto';
import { db } from '../_lib/db.mjs';
import { send, readJson, requireAdmin, sameOrigin, str } from '../_lib/http.mjs';
import { setSetting } from '../_lib/settings.mjs';
import { giveawaySettings, eligible, active, MONTH, monthTO, shortName } from '../_lib/giveaway.mjs';
import { claimLink, skillQuestion } from '../_lib/claim.mjs';
import { siteUrl } from '../_lib/alerts.mjs';
const STATUS = ['drawn', 'contacted', 'skill_passed', 'prize_sent', 'void'], TSTATUS = ['planned', 'sent', 'declined'];
const val = v => { const n = Math.round(+v); return Number.isFinite(n) && n > 0 && n < 100000 ? n : null; };
export default async function handler(req, res) {
  const ADM = await requireAdmin(req);
  if (!ADM) return send(res, 401, { ok: false });
  const pool = await db().catch(() => null);
  if (!pool) return send(res, 503, { ok: false, error: 'The database is not connected yet.' });
  const u = new URL(req.url, 'http://x'), g = await giveawaySettings(pool);
  const site = siteUrl(req);
  /* names go public only with the winner's permission, given on the claim form */
  const view = d => { const disp = d.lead_id ? shortName(d.winner_name, g.fullNames) : d.winner_name, ok = !!(d.claim && d.claim.publicity);
    return { ...d, display: disp, pub_display: ok ? disp : 'Winner (name withheld)', pub_company: ok ? d.winner_company : '', publicity: d.claim ? !!d.claim.publicity : null,
      claim_link: d.practice ? null : claimLink(site, d.id), skill_a: undefined,
      entry: Math.max(0, Array.isArray(d.entrant_ids) ? d.entrant_ids.indexOf(+d.lead_id) : 0), entrant_ids: undefined }; };
  if (req.method === 'GET') {
    const month = MONTH.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : null;
    const draws = (await pool.query('select d.*, l.email from og_draws d left join og_leads l on l.id = d.lead_id where not d.practice order by d.month desc, d.drawn_at desc')).rows.map(view);
    const pool_ = month ? (await eligible(pool, month, g)).map(r => ({ ...r, display: shortName(r.name, g.fullNames) })) : null;
    const thanks = (await pool.query('select t.*, coalesce(l.email, p.email) email from og_thanks t left join og_leads l on l.id = t.lead_id left join og_people p on p.id = t.person_id order by t.created_at desc limit 300')).rows;
    const act = month ? await active(pool, month) : null;
    return send(res, 200, { ok: true, settings: g, current: monthTO(), draws, month, eligible: pool_, thanks, active: act });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (!sameOrigin(req)) return send(res, 403, { ok: false });
  let b; try { b = await readJson(req, 16 * 1024); } catch { return send(res, 400, { ok: false }); }
  if (b.op === 'settings') {
    const n = { enabled: !!b.enabled, prize: str(b.prize, 60) || g.prize, prizeValue: val(b.prizeValue) || g.prizeValue, prizeExamples: str(b.prizeExamples, 140) || '',
      thanksOn: !!b.thanksOn, thanksExamples: str(b.thanksExamples, 140) || '', minMinutes: Math.max(0, Math.min(120, Math.round(+b.minMinutes || 0))),
      sponsor: str(b.sponsor, 120) || '', contact: str(b.contact, 120) || '', region: str(b.region, 80) || g.region,
      excludeWinnersMonths: Math.max(0, Math.min(36, Math.round(+b.excludeWinnersMonths || 0))), fullNames: !!b.fullNames };
    if (n.contact && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(n.contact)) return send(res, 400, { ok: false, error: 'Enter a valid contact email for the rules.' });
    if (n.enabled && (!n.sponsor || !n.contact)) return send(res, 400, { ok: false, error: 'Add the sponsor’s legal name and a contact email before turning the giveaway on. They appear in the official rules.' });
    await setSetting(pool, 'giveaway', n);
    return send(res, 200, { ok: true, settings: n });
  }
  if (b.op === 'draw') {
    const month = b.month;
    if (!MONTH.test(month || '')) return send(res, 400, { ok: false, error: 'Pick a month.' });
    if (month >= monthTO()) return send(res, 400, { ok: false, error: 'A month can only be drawn once it has ended. Use a practice run to try the animation.' });
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(4242)');
      const live = (await c.query("select * from og_draws where month=$1 and status <> 'void' and not practice", [month])).rows[0];
      let excluded = [];
      if (live) {
        if (!b.redraw || +b.redrawOf !== +live.id) { await c.query('rollback'); return send(res, 409, { ok: false, error: 'This month already has a winner. Mark that draw void with a reason to draw again.' }); }
        const reason = str(b.reason, 200);
        if (!reason) { await c.query('rollback'); return send(res, 400, { ok: false, error: 'Give a reason for the redraw, for example “did not reply within 7 days”.' }); }
        await c.query("update og_draws set status='void', void_reason=$2 where id=$1", [live.id, reason]);
      }
      excluded = (await c.query('select lead_id from og_draws where month=$1 and lead_id is not null', [month])).rows.map(r => +r.lead_id);
      const pool_ = (await eligible(c, month, g)).filter(r => !excluded.includes(+r.id));
      if (!pool_.length) { await c.query('rollback'); return send(res, 400, { ok: false, error: 'No eligible entries for that month.' }); }
      const w = pool_[crypto.randomInt(pool_.length)];
      const sq = skillQuestion(), prize = str(b.prize, 120) || g.prize;
      const d = (await c.query(`insert into og_draws (month, prize, lead_id, winner_name, winner_company, entries, entrant_ids, skill_q, skill_a) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
        [month, prize, w.id, w.name, w.company, pool_.length, JSON.stringify(pool_.map(r => +r.id)), sq.q, sq.a])).rows[0];
      await c.query('commit');
      return send(res, 200, { ok: true, draw: view(d), index: pool_.findIndex(r => r.id === w.id), entries: pool_.length });
    } catch (e) { await c.query('rollback').catch(() => {}); console.error('draw', e.message); return send(res, 500, { ok: false, error: 'The draw failed. Nothing was recorded.' }); }
    finally { c.release(); }
  }
  if (b.op === 'status') {
    if (!STATUS.includes(b.status)) return send(res, 400, { ok: false });
    if (b.status === 'void' && !str(b.reason, 200)) return send(res, 400, { ok: false, error: 'Give a reason.' });
    await pool.query('update og_draws set status=$2, notes=coalesce($3, notes), void_reason=case when $2=\'void\' then $4 else void_reason end where id=$1 and not practice', [+b.id || 0, b.status, str(b.notes, 500), str(b.reason, 200)]);
    return send(res, 200, { ok: true });
  }
  if (b.op === 'drawPrize') {
    /* what this month's prize actually is, e.g. "Leafs tickets for two"; fixed once the winner has claimed */
    const p = str(b.prize, 120); if (!p) return send(res, 400, { ok: false, error: 'Describe the prize.' });
    const r = await pool.query("update og_draws set prize=$2 where id=$1 and not practice and claim_at is null and status <> 'void' returning id", [+b.id || 0, p]);
    return send(res, r.rowCount ? 200 : 409, { ok: !!r.rowCount, error: r.rowCount ? undefined : 'The prize can’t be changed after the winner has claimed.' });
  }
  /* discretionary thank-yous: you choose who, nobody enters, nothing is drawn */
  if (b.op === 'thank') {
    const what = str(b.what, 140); if (!what) return send(res, 400, { ok: false, error: 'Say what you’re giving.' });
    const l = (await pool.query('select l.id, l.person_id, coalesce(p.name, l.name) name, coalesce(p.company, l.company) company from og_leads l left join og_people p on p.id = l.person_id where l.id=$1', [+b.leadId || 0])).rows[0];
    if (!l) return send(res, 404, { ok: false, error: 'That person wasn’t found.' });
    const t = (await pool.query('insert into og_thanks (month, person_id, lead_id, name, company, what, value, notes, by_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *',
      [MONTH.test(b.month || '') ? b.month : monthTO(), l.person_id, l.id, l.name, l.company, what, val(b.value), str(b.notes, 500), ADM.name || null])).rows[0];
    return send(res, 200, { ok: true, thanks: t });
  }
  if (b.op === 'thankStatus') {
    if (!TSTATUS.includes(b.status)) return send(res, 400, { ok: false });
    const r = await pool.query('update og_thanks set status=$2, notes=coalesce($3, notes) where id=$1 returning id', [+b.id || 0, b.status, str(b.notes, 500)]);
    return send(res, r.rowCount ? 200 : 404, { ok: !!r.rowCount });
  }
  if (b.op === 'thankDelete') {
    const r = await pool.query('delete from og_thanks where id=$1', [+b.id || 0]);
    return send(res, r.rowCount ? 200 : 404, { ok: !!r.rowCount });
  }
  if (b.op === 'resetClaim') {
    /* lets the winner start over, e.g. if their connection dropped mid-question; a new question is set */
    const sq = skillQuestion();
    const r = await pool.query(`update og_draws set claim = null, claim_at = null, claim_opened_at = null, skill_q = $2, skill_a = $3,
      notes = concat_ws(E'\n', notes, $4::text), status = case when status = 'skill_passed' then 'contacted' else status end where id=$1 and not practice returning id`,
      [+b.id || 0, sq.q, sq.a, 'Claim reset ' + new Date().toISOString().slice(0, 10) + (ADM.name ? ' by ' + ADM.name : '') + (str(b.reason, 200) ? ': ' + str(b.reason, 200) : '')]);
    return send(res, r.rowCount ? 200 : 404, { ok: !!r.rowCount });
  }
  return send(res, 400, { ok: false });
}
