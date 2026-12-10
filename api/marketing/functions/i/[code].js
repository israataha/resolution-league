const escape = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

const mark = `<svg class="ic" aria-hidden="true" width="30" height="30" viewBox="0 0 220 220" style="overflow: visible"><path d="M150 84 V20" stroke="#2B2633" stroke-width="7" stroke-linecap="round" fill="none"></path><path d="M150 18 C170 12 188 30 212 28 C193 38 174 44 150 54 Z" fill="#FF6F61" stroke="#2B2633" stroke-width="6" stroke-linejoin="round"></path><path d="M171.0 24.5 L173.1 30.1 L179.1 30.4 L174.4 34.1 L176.0 39.9 L171.0 36.6 L166.0 39.9 L167.6 34.1 L162.9 30.4 L168.9 30.1 Z" fill="#FFFFFF"></path><circle cx="150" cy="15" r="8" fill="#2B2633"></circle><path d="M100 205 L111 94 Q113 80 127 80 L176 80 Q190 80 192 94 L206 205 Z" fill="#FF6F61" stroke="#2B2633" stroke-width="7" stroke-linejoin="round"></path><path d="M56 205 L62 134 Q64 121 77 121 L128 121 Q141 121 142 134 L147 205 Z" fill="#FFF1E2" stroke="#2B2633" stroke-width="7" stroke-linejoin="round"></path><path d="M14 205 L18 162 Q19 150 31 150 L74 150 Q86 150 87 162 L90 205 Z" fill="#7CAEDB" stroke="#2B2633" stroke-width="7" stroke-linejoin="round"></path></svg>`;
const friends = '/assets/league-friends-b7e2d797.png';

function page(title, content, status, inviter = '') {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · Resolution League</title>
<link rel="stylesheet" href="/fonts/fonts.css"><style>
*{box-sizing:border-box}
body{margin:0;background:#fff8ee;color:#2b2633;font:1rem/1.55 'DM Sans',system-ui,sans-serif}
header{padding:1.4rem max(5vw,1rem);border-bottom:1px solid #e8dbcd}
.brand{display:inline-flex;align-items:center;gap:.65rem;color:inherit;text-decoration:none;font-weight:700;font-size:1.15rem}
.brand svg{width:2.25rem;height:2.25rem}
main{max-width:64rem;margin:clamp(2rem,8vh,6rem) auto;padding:0 1.2rem 2rem}
article{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.85fr);background:#fffcf7;border:1.5px solid #d7c5b6;border-radius:1.8rem;overflow:hidden;box-shadow:0 6px 0 #ead8c8}
.content{padding:clamp(1.5rem,4vw,3.8rem);min-width:0;overflow-wrap:anywhere}
.art{display:grid;place-items:center;background:radial-gradient(ellipse at center,#fff4dd 0%,#ffddc5 67%,#ffd2ba 100%);padding:1.4rem}
.art img,.facts img{mix-blend-mode:multiply}.art img{width:100%;max-width:23rem;height:auto}
h1{font:700 clamp(2.4rem,4.6vw,4rem)/1.04 'Fraunces',Georgia,serif;letter-spacing:-.035em;margin:.6rem 0 1.2rem;text-wrap:balance}
.inviter{color:#674939;margin:0}
.facts{display:flex;align-items:center;gap:.65rem;flex-wrap:wrap;margin:1.25rem 0 1.6rem;font-weight:600}
.facts img{width:2.3rem;height:2.3rem}
a{color:#8f3028;text-underline-offset:.16em}
.actions{display:flex;flex-wrap:wrap;gap:1rem}.primary,.secondary{display:inline-flex;align-items:center;justify-content:center;gap:1rem;padding:.8rem 1.45rem;border:0;border-radius:1rem;background:#ae3a33;color:white;font:700 1.05rem/1.4 'DM Sans',sans-serif;text-decoration:none;box-shadow:0 4px 0 #822a25;cursor:pointer}
.primary:hover{background:#92302b}.secondary{background:#fff8ee;color:#8f3028;border:1px solid #bca49a;box-shadow:0 4px 0 #ead8c8}.secondary:hover{background:#ffece0}
:focus-visible{outline:3px solid #215c91;outline-offset:4px}
@media(max-width:640px){header{padding:.85rem 1rem}main{margin:1.2rem auto;padding:0 .9rem 1.5rem}
article{grid-template-columns:1fr}.art{grid-row:1;height:7rem;padding:.3rem}.art img{height:6.4rem;width:auto;max-width:100%;object-fit:contain}.actions a{width:100%}}
</style></head><body><header><a class="brand" href="/">${mark}Resolution League</a></header>
<main><article><div class="content">${inviter ? '<p class="inviter"><strong>'+escape(inviter)+'</strong> invited you to join</p>' : ''}
<h1>${escape(title)}</h1>${content}</div><div class="art" aria-hidden="true"><img alt="" src="${friends}"></div></article></main></body></html>`, {
    status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  });
}

const unavailable = () => page('Invite unavailable', '<p>This invite is invalid or has expired. Ask the person who invited you for a fresh link.</p><a href="/">Back to Resolution League</a>', 404);
export async function onRequestGet({ params }) {
  const code = params.code;
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(code)) return unavailable();
  const encoded = encodeURIComponent(code);
  try {
    const response = await fetch('https://api.resolutionleague.com/invites/' + encoded, {
      headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 || response.status === 410) return unavailable();
    if (!response.ok) throw new Error('Preview unavailable');
    const { league, invitedBy } = await response.json();
    if (typeof league?.name !== 'string' || !Number.isInteger(league.memberCount) || !Number.isInteger(league.roundCount)) throw new Error('Invalid preview');
    return page(league.name, `<p class="facts"><img src="/assets/leaderboard.svg" alt="">
${league.memberCount} member${league.memberCount === 1 ? '' : 's'} <span aria-hidden="true">·</span> ${league.roundCount} rounds</p>
<div class="actions">
<a class="primary" href="https://app.resolutionleague.com/i/${encoded}">Open on web</a>
<a class="secondary" href="resolutionleague://invite/${encoded}">Open in app</a>
</div>`, 200, invitedBy?.displayName || invitedBy?.handle || 'A league member');
  } catch {
    return page('Preview temporarily unavailable', '<p>Refresh this page to try again.</p>', 503);
  }
}
