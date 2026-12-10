/* Monthly giveaway: settings, who is eligible in a month, and the public rules text. */
import { getSetting } from './settings.mjs';
export const DEFAULTS = { enabled: false, prize: '$100 gift card', minMinutes: 3, sponsor: '', contact: '', region: 'Canada, excluding Quebec', excludeWinnersMonths: 12, fullNames: false };
export async function giveawaySettings(pool) { return Object.assign({}, DEFAULTS, await getSetting(pool, 'giveaway', {}) || {}); }
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthTO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
export const monthLabel = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/* one entry per person: registered, opted in on any device, and active for at least minMinutes in that month across all their devices (Toronto time) */
export async function eligible(pool, month, g) {
  const minMs = Math.max(0, +g.minMinutes || 0) * 60000, ex = Math.max(0, +g.excludeWinnersMonths || 0);
  return (await pool.query(`
    with b as (select (($1 || '-01')::timestamp at time zone 'America/Toronto') s, ((($1 || '-01')::timestamp + interval '1 month') at time zone 'America/Toronto') e),
    act as (
      select coalesce(l.person_id, -l.id) pk, min(l.id) id, sum(x.duration_ms) ms, count(*) sessions
      from og_leads l join og_sessions x on x.vid = l.vid, b
      where coalesce(l.person_id, -l.id) in (select coalesce(person_id, -id) from og_leads where draw_entry)
        and not x.internal and x.started_at >= b.s and x.started_at < b.e and l.created_at < b.e
      group by 1 having sum(x.duration_ms) >= $2),
    won as (
      select distinct coalesce(l.person_id, -l.id) pk from og_draws d join og_leads l on l.id = d.lead_id
      where d.status <> 'void' and not d.practice and d.month < $1 and $3 > 0
        and to_date(d.month || '-01', 'YYYY-MM-DD') >= to_date($1 || '-01', 'YYYY-MM-DD') - ($3 || ' months')::interval)
    select a.id, coalesce(p.name, l.name) name, coalesce(p.company, l.company) company, a.ms, a.sessions::int from act a join og_leads l on l.id = a.id left join og_people p on p.id = l.person_id
    where a.pk not in (select pk from won) order by a.id`, [month, minMs, ex])).rows;
}
export const shortName = (n, full) => { const p = String(n || '').trim().split(/\s+/); return full || p.length < 2 ? p.join(' ') : p[0] + ' ' + p[p.length - 1][0].toUpperCase() + '.'; };
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function rulesPage(g) {
  const ready = g.enabled && g.sponsor && g.contact;
  const body = ready ? `
<p class="k">Official rules</p><h1>Oongalee monthly giveaway</h1>
<p><b>No purchase necessary.</b> Each month, one ${h(g.prize)} is awarded to a randomly selected active user who registered through the Oongalee planning and buying deck.</p>
<h2>Sponsor</h2><p>${h(g.sponsor)} (the “Sponsor”). Questions: <a href="mailto:${h(g.contact)}">${h(g.contact)}</a>.</p>
<h2>Who can enter</h2><p>Legal residents of ${h(g.region)} who have reached the age of majority in their province or territory and work in advertising, media or marketing, at an agency or an advertiser. Employees of the Sponsor, its partners, and anyone involved in running the giveaway, and members of their households, cannot win.</p>
<p>Some employers limit the gifts their staff may accept. By entering, you confirm that accepting the prize is allowed by your employer’s policies. If it is not, you may decline the prize.</p>
<h2>How to enter</h2><p>Register through the deck’s sign-up form and tick the box to enter the monthly giveaway. Entering is free and is separate from agreeing to be contacted. Each person can hold one entry per month, whatever the number of devices or sign-ups.</p>
<h2>Who is eligible in a month</h2><p>To be in a month’s draw you must be registered and entered, and have used the deck for at least ${h(g.minMinutes)} minute${+g.minMinutes === 1 ? '' : 's'} in total during that calendar month (Toronto time), as measured by the deck.${+g.excludeWinnersMonths ? ` A person who has won cannot win again for ${h(g.excludeWinnersMonths)} months.` : ''}</p>
<h2>The draw</h2><p>The winner is selected at random by computer from all eligible entries, within the first ten business days of the following month. Odds depend on the number of eligible entries that month.</p>
<h2>Prize</h2><p>One ${h(g.prize)} per month. The prize must be accepted as awarded and cannot be exchanged for cash.</p>
<h2>Winning</h2><p>The selected entrant is contacted by email and must reply within 7 days and correctly answer a time-limited, mathematical skill-testing question without assistance before being declared a winner. If they do not, or are found ineligible, another eligible entry is drawn.</p>
<p>By accepting the prize, the winner agrees that their first name, last initial and company may be shared in a winners announcement.</p>
<h2>Privacy</h2><p>Entry information is used to run the giveaway and as described in the <a href="/privacy">privacy notice</a>.</p>
<h2>General</h2><p>The Sponsor may end or change the giveaway with notice on this page. Entries made by automated means are void. These rules are governed by the laws of Ontario and the federal laws of Canada that apply there.</p>`
    : `<p class="k">Monthly giveaway</p><h1>There’s no giveaway running right now</h1><p>Check back later, or <a href="/">return to the deck</a>.</p>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Giveaway rules · Oongalee</title>
<style>@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-400-normal.woff2) format('woff2');font-weight:400}@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-600-normal.woff2) format('woff2');font-weight:600}
body{margin:0;background:#F4EFF7;color:#271A35;font:15px/1.6 Poppins,system-ui,sans-serif}main{max-width:720px;margin:0 auto;padding:40px 24px 60px}h1{font-size:30px;line-height:1.2;margin:4px 0 14px}h2{font-size:17px;margin:26px 0 4px}.k{font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#70359B;margin:22px 0 0}a{color:#70359B}img{height:32px}</style></head>
<body><main><img src="/img/logo-plum.png" alt="Oongalee">${body}<p style="margin-top:36px"><a href="/">← Back to the deck</a></p></main></body></html>`;
}
