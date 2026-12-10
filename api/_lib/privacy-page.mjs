/* The privacy notice, with the contact email from the admin settings. */
const h = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function privacyPage(contact, S = {}) {
  const C = h(contact), who = S.name ? h(S.name) + (S.address ? ', ' + h(S.address) : '') : '';
  const mail = C ? `<a href="mailto:${C}">${C}</a>` : 'the Oongalee team, using “Ask a question” in the deck’s menu';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Privacy · Oongalee planning and buying deck</title>
<style>@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-400-normal.woff2) format('woff2');font-weight:400}@font-face{font-family:Poppins;src:url(/fonts/poppins-latin-600-normal.woff2) format('woff2');font-weight:600}
body{margin:0;background:#F4EFF7;color:#271A35;font:16px/1.6 Poppins,system-ui,sans-serif}main{max-width:720px;margin:0 auto;padding:56px 24px 80px}
h1{font-size:34px;line-height:1.15;margin:8px 0 18px}h2{font-size:18px;margin:30px 0 6px}p,li{color:#3B2C49}a{color:#70359B}.k{font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#70359B}</style></head>
<body><main>
<p class="k">Oongalee planning and buying deck</p><h1>How this deck uses your information</h1>
<p>This deck measures how it is used so the Oongalee team can make it more useful for the agency planners and buyers and the brands who use it. Here is what that covers.</p>
<h2>What we record automatically</h2>
<ul><li>Which slides are viewed, for how long, and how people move through the deck.</li><li>Which buttons, options and controls are used, including planner settings (for example objective, category and a budget band).</li><li>General device and location information: device type, browser, screen size, language, time zone, and approximate country, region and city derived by our hosting provider. We do not store your IP address.</li><li>The link you arrived from, including any campaign or tracking code in it.</li><li>A random identifier saved in your browser so return visits can be recognised. It contains no personal details.</li></ul>
<h2>What you choose to give us</h2>
<p>If you register, we store your name, work email, company and, optionally, the brand you are planning for, together with your usage of the deck. We use these to follow up only in the ways you agree to when you register. If you tick the contact box, the Oongalee team may contact you about this deck and your plan; you can withdraw that consent at any time.</p>
<p>If you send a question or a campaign brief from the deck, we store what you send with your name and email so the team can reply.</p>
<h2>Personal links</h2>
<p>If the Oongalee team sent you a personal link, visits through that link are linked to the name, company and email the link was created for, even if you don&#8217;t register, and the team may be notified when it is opened so they can follow up. If the link is forwarded, visits by others are recorded against the original recipient.</p>
<h2>What we don&#8217;t do</h2>
<p>We do not sell this information, use advertising cookies, or record what you type into the planner&#8217;s free-text fields (only whether they were filled in).</p>
<h2>Retention and access</h2>
<p>Usage records are deleted automatically after 24 months. Registration details and personal-link records are kept until you ask us to delete them. We keep a record of when consent was given or withdrawn and when data was deleted, without your details. To see, correct or delete your information, withdraw consent, or stop receiving personal links and follow-up, contact ${mail}. We act on requests within 30 days.</p>
<h2>Opting out</h2>
<p>Clearing this site&#8217;s data in your browser resets the identifier. Using the deck through a general link, without registering, keeps your usage anonymous.</p>
<h2>Contact</h2>
<p>Questions about this notice: ${mail}.</p>${who ? `<p>This deck is operated by ${who}.</p>` : ''}
<h2>Emails from us</h2>
<p>We email you only with your consent, or where the law allows it because of a business relationship or your published business contact details. Every email includes a link to unsubscribe, and we act on unsubscribes within 10 business days.</p>
<p style="margin-top:36px"><a href="/">← Back to the deck</a></p>
</main></body></html>
`;
}
