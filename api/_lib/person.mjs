/* One person can sign up on several devices and hold a personal link: they are tied together by email. */
export async function personScope(q, seed) {
  const emails = new Set(), vids = new Set(), tokens = new Set();
  if (seed.leadId) { const l = (await q.query('select vid, email from og_leads where id=$1', [seed.leadId])).rows[0]; if (l) { if (l.vid) vids.add(l.vid); if (l.email) emails.add(l.email.toLowerCase()); } }
  if (seed.vid) { vids.add(seed.vid); const l = (await q.query('select email from og_leads where vid=$1', [seed.vid])).rows[0]; if (l && l.email) emails.add(l.email.toLowerCase()); }
  if (seed.token) { const r = (await q.query('select token, email from og_recipients where token=$1', [seed.token])).rows[0]; if (r) { tokens.add(r.token); if (r.email) emails.add(r.email.toLowerCase()); } }
  const E = [...emails];
  if (E.length) {
    (await q.query('select vid from og_leads where lower(email) = any($1)', [E])).rows.forEach(r => r.vid && vids.add(r.vid));
    (await q.query('select token from og_recipients where lower(email) = any($1)', [E])).rows.forEach(r => tokens.add(r.token));
  }
  return { emails: E, vids: [...vids], tokens: [...tokens] };
}
/* the person's details: newest sign-up wins for name and company; consent and giveaway entry count if given on any device */
export async function personLead(q, emails) {
  if (!emails.length) return null;
  const rows = (await q.query('select * from og_leads where lower(email) = any($1) order by created_at desc', [emails])).rows;
  if (!rows.length) return null;
  const l = { ...rows[0] }, c = rows.filter(r => r.consent_contact).sort((a, b) => new Date(b.consent_at || 0) - new Date(a.consent_at || 0))[0];
  l.consent_contact = !!c; if (c) { l.consent_at = c.consent_at; l.consent_text = c.consent_text; }
  l.draw_entry = rows.some(r => r.draw_entry); l.devices = rows.length; l.first_registered = rows[rows.length - 1].created_at; l.ids = rows.map(r => +r.id);
  return l;
}
