/* A winner claims their prize: eligibility, prize choice, consent to be named, then a timed skill-testing question. One attempt. */
import { db } from './_lib/db.mjs';
import { readClaimToken, skillQuestion, CLAIM_DAYS, ANSWER_SECONDS, PROVINCES } from './_lib/claim.mjs';
import { giveawaySettings, monthLabel, shortName } from './_lib/giveaway.mjs';
import { alertSettings, postAlert, plain, siteUrl } from './_lib/alerts.mjs';
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${h(title)} · Oongalee</title>
<style>@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-400-normal.woff2) format('woff2');font-weight:400}@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-600-normal.woff2) format('woff2');font-weight:600}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F4EFF7;color:#271A35;font:15.5px/1.55 Poppins,system-ui,sans-serif;padding:24px}main{width:min(560px,100%);background:#fff;border-radius:18px;padding:30px;box-shadow:0 20px 60px rgba(39,26,53,.12)}
img{height:30px}h1{font-size:24px;line-height:1.25;margin:18px 0 8px}p{color:#3B2C49}label{display:block;font-weight:600;font-size:14px;margin:14px 0 4px}label.c{display:flex;gap:10px;align-items:flex-start;font-weight:400}label.c input{margin-top:4px;flex:none}
input[type=text],input[type=number],select{width:100%;box-sizing:border-box;min-height:42px;border:1px solid #D6C9DF;border-radius:10px;padding:0 12px;font:inherit;background:#fff}button{font:inherit;font-weight:600;background:#70359B;color:#fff;border:0;border-radius:99px;padding:11px 22px;cursor:pointer;margin-top:18px}
.q{font-size:clamp(20px,6vw,30px);font-weight:600;letter-spacing:.02em;background:#F4EFF7;border-radius:12px;padding:16px;text-align:center;margin:10px 0}.s{font-size:13px;color:#63516F}.k{font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#70359B;margin:18px 0 0}a{color:#70359B}.r{display:flex;gap:16px}.r label{font-weight:400;display:flex;gap:6px;align-items:center;margin:6px 0}</style></head>
<body><main><img src="/img/logo-plum.png" alt="Oongalee">${body}<p class="s" style="margin-top:22px"><a href="/contest-rules">Giveaway rules</a> · <a href="/privacy">Privacy</a></p></main></body></html>`;
}
async function formBody(req) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > 8192) break; chunks.push(c); } return new URLSearchParams(Buffer.concat(chunks).toString('utf8')); }
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const u = new URL(req.url, 'http://x'), f = req.method === 'POST' ? await formBody(req) : new URLSearchParams();
  const t = f.get('t') || u.searchParams.get('t'), id = readClaimToken(t);
  const pool = await db().catch(() => null);
  const bad = (code, title, msg) => { res.statusCode = code; return res.end(page(title, `<h1>${h(title)}</h1><p>${msg}</p>`)); };
  if (!id || !pool) return bad(id ? 503 : 404, 'This link isn’t valid', 'It may have been copied incompletely. Reply to the email you received and we’ll help.');
  const d = (await pool.query('select d.*, l.email from og_draws d left join og_leads l on l.id = d.lead_id where d.id=$1 and not d.practice', [id])).rows[0];
  if (!d || d.status === 'void') return bad(410, 'This claim is closed', 'This prize can no longer be claimed. If you think that’s a mistake, reply to the email you received.');
  const g = await giveawaySettings(pool), prize = h(d.prize || g.prize), month = h(monthLabel(d.month)), C = d.claim || {};
  const hidden = `<input type="hidden" name="t" value="${h(t)}">`;
  if (d.claim_at || C.result) {
    if (C.result === 'won') return res.end(page('Claimed', `<h1>You’ve claimed your prize</h1><p>${C.choice === 'charity' ? `We’ll make a donation of the same value as the ${prize} to ${h(C.charity)} in your name` : `We’ll be in touch to get your ${prize} to you`} within 10 business days. Thanks for using the deck.</p>`));
    return res.end(page('Claim closed', `<h1>This claim is closed</h1><p>${C.result === 'ineligible' ? 'Thanks for letting us know. Under the rules this prize goes to another entrant.' : C.result === 'timeout' ? 'The time for the skill-testing question ran out, so under the rules the prize goes to another entrant.' : 'The answer to the skill-testing question wasn’t correct, so under the rules the prize goes to another entrant.'}</p>`));
  }
  const deadline = new Date(new Date(d.drawn_at).getTime() + CLAIM_DAYS * 864e5);
  if (!d.claim_opened_at && Date.now() > deadline.getTime() + 864e5) return bad(410, 'The claim period has ended', `Prizes must be claimed within ${CLAIM_DAYS} days of the draw. Reply to the email you received if you think there’s been a mistake.`);
  const op = req.method === 'POST' ? f.get('op') : null;
  /* step 2: the question, after the details are in */
  if (op === 'start' && !d.claim_opened_at) {
    const prov = f.get('province'), choice = f.get('choice') === 'charity' ? 'charity' : 'giftcard', charity = (f.get('charity') || '').trim().slice(0, 120);
    const name = (f.get('name') || '').trim().slice(0, 80), employer = f.get('employer') === 'yes', notPublic = f.get('notpublic') === 'yes', publicity = f.get('publicity') === 'yes';
    const err = !PROVINCES[prov] ? 'Choose your province or territory.' : !name ? 'Add your full name.' : choice === 'charity' && !charity ? 'Name the charity you’d like us to donate to.' : !employer || !notPublic ? 'Confirm both statements to continue.' : null;
    if (!err && prov === 'QC') {
      await pool.query(`update og_draws set claim = $2, claim_at = now() where id=$1`, [id, JSON.stringify({ result: 'ineligible', reason: 'Quebec resident', name, province: prov, at: new Date().toISOString() })]);
      return res.end(page('Not eligible', `<h1>Sorry, this giveaway isn’t open to Quebec residents</h1><p>Under the rules this prize goes to another entrant. Thanks for using the deck.</p>`));
    }
    if (!err) {
      const sq = d.skill_q && d.skill_a != null ? { q: d.skill_q, a: d.skill_a } : skillQuestion();
      const claim = { stage: 'question', name, province: prov, choice, charity: choice === 'charity' ? charity : null, employer_ok: employer, not_public_sector: notPublic, publicity };
      const r = await pool.query(`update og_draws set claim_opened_at = now(), claim = $2, skill_q = $3, skill_a = $4 where id=$1 and claim_opened_at is null returning claim_opened_at`, [id, JSON.stringify(claim), sq.q, sq.a]);
      if (r.rowCount) return res.end(page('Skill-testing question', `<p class="k">${month} giveaway</p><h1>One last step: the skill-testing question</h1><p>Answer without help, within ${ANSWER_SECONDS / 60} minutes. Work it out using the usual order of operations (multiplication before addition and subtraction). You have one attempt.</p>
<div class="q"><span style="white-space:nowrap">${h(sq.q)} = ?</span></div><form method="post" action="/claim">${hidden}<input type="hidden" name="op" value="answer"><label for="a">Your answer</label><input id="a" name="answer" type="number" inputmode="numeric" required autofocus><button type="submit">Submit answer</button></form>`));
    }
    if (err) return res.end(page('Claim your prize', claimForm(month, prize, hidden, d, f, err)));
  }
  /* step 3: the answer */
  if (d.claim_opened_at) {
    if (op === 'answer') {
      const secs = Math.round((Date.now() - new Date(d.claim_opened_at).getTime()) / 1000), ans = parseInt(f.get('answer'), 10);
      const result = secs > ANSWER_SECONDS + 15 ? 'timeout' : ans === d.skill_a ? 'won' : 'wrong';
      const claim = { ...C, stage: 'done', result, answer: Number.isFinite(ans) ? ans : null, seconds: secs, at: new Date().toISOString() };
      const r = await pool.query(`update og_draws set claim = $2, claim_at = now(), status = case when $3 = 'won' then 'skill_passed' else status end where id=$1 and claim_at is null returning id`, [id, JSON.stringify(claim), result]);
      if (r.rowCount) {
        const a = await alertSettings(pool).catch(() => null);
        if (a) await postAlert(a.webhook, `Giveaway claim for ${plain(monthLabel(d.month))}: ${plain(C.name || d.winner_name)} ${result === 'won' ? `answered correctly and chose ${C.choice === 'charity' ? 'a donation to ' + plain(C.charity) : 'the prize'}.` : result === 'timeout' ? 'ran out of time on the skill question.' : 'answered the skill question incorrectly.'} ${siteUrl(req)}/admin#gwV`);
      }
      if (result === 'won') return res.end(page('Congratulations', `<p class="k">${month} giveaway</p><h1>Correct, and congratulations!</h1><p>${C.choice === 'charity' ? `We’ll make a donation of the same value as the ${prize} to ${h(C.charity)} in your name` : `We’ll be in touch to get your ${prize} to you`} within 10 business days.${C.publicity ? ' Thanks for letting us share your win.' : ' We won’t name you in any announcement.'}</p>`));
      return res.end(page('Claim closed', `<h1>${result === 'timeout' ? 'Time ran out' : 'That answer isn’t correct'}</h1><p>Under the rules, only one attempt within ${ANSWER_SECONDS / 60} minutes is allowed, so this prize goes to another entrant. Thanks for taking part.</p>`));
    }
    const left = ANSWER_SECONDS + 15 - Math.round((Date.now() - new Date(d.claim_opened_at).getTime()) / 1000);
    if (left <= 0) return res.end(page('Time ran out', `<h1>Time ran out</h1><p>The skill-testing question had to be answered within ${ANSWER_SECONDS / 60} minutes of opening it. Reply to the email you received if something went wrong.</p>`));
    return res.end(page('Skill-testing question', `<h1>Your skill-testing question</h1><p>About ${Math.max(1, Math.ceil(left / 60))} minute${left > 60 ? 's' : ''} left. One attempt.</p><div class="q"><span style="white-space:nowrap">${h(d.skill_q)} = ?</span></div><form method="post" action="/claim">${hidden}<input type="hidden" name="op" value="answer"><label for="a">Your answer</label><input id="a" name="answer" type="number" inputmode="numeric" required autofocus><button type="submit">Submit answer</button></form>`));
  }
  /* step 1: details */
  return res.end(page('Claim your prize', claimForm(month, prize, hidden, d, f, null)));
}
function claimForm(month, prize, hidden, d, f, err) {
  const v = k => h(f.get(k) || ''), sel = f.get('province') || '';
  return `<p class="k">${month} giveaway</p><h1>You’ve been drawn, ${h(shortName(d.winner_name, true).split(' ')[0] || '')}!</h1>
<p>Confirm a few details, choose your prize, then answer a short skill-testing question. Please read the <a href="/contest-rules">rules</a> first.</p>
${err ? `<p style="color:#8C1F1F;font-weight:600">${h(err)}</p>` : ''}
<form method="post" action="/claim">${hidden}<input type="hidden" name="op" value="start">
<label for="n">Full name</label><input id="n" name="name" type="text" value="${v('name') || h(d.winner_name || '')}" required>
<label for="p">Province or territory where you live</label><select id="p" name="province" required><option value="">Choose…</option>${Object.entries(PROVINCES).map(([k, l]) => `<option value="${k}"${sel === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
<label>Your prize</label><div class="r"><label><input type="radio" name="choice" value="giftcard"${f.get('choice') !== 'charity' ? ' checked' : ''}> ${prize}</label><label><input type="radio" name="choice" value="charity"${f.get('choice') === 'charity' ? ' checked' : ''}> A donation of the same value to charity</label></div>
<label for="ch">If donating: which registered Canadian charity?</label><input id="ch" name="charity" type="text" value="${v('charity')}" placeholder="e.g. Daily Bread Food Bank">
<label class="c"><input type="checkbox" name="employer" value="yes"${f.get('employer') === 'yes' ? ' checked' : ''}> I’ve checked that my employer’s policies allow me to accept this prize (or I’ve chosen the charity donation).</label>
<label class="c"><input type="checkbox" name="notpublic" value="yes"${f.get('notpublic') === 'yes' ? ' checked' : ''}> I don’t work for a government, government agency or Crown corporation, and I don’t buy media for a public-sector client.</label>
<label class="c"><input type="checkbox" name="publicity" value="yes"${f.get('publicity') === 'yes' ? ' checked' : ''}> <span>You may announce my win as my first name, last initial and company. <span class="s">(optional)</span></span></label>
<button type="submit">Continue to the skill-testing question</button><p class="s">The question appears next and must be answered within 3 minutes, so have a moment free.</p></form>`;
}
