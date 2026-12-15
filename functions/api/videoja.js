// Goedkeurlink voor de Deal-alarm-video (gebruiker 15 dec: de Ja-klik in Telegram kwam nooit aan).
//
//   GET  /api/videoja?t=TOKEN   pagina met de vraag en één knop (geen actie bij alleen openen)
//   POST /api/videoja           {t} → keuze opslaan in Brevo (contact videoja@vluchtdeals.com, veld PRIJSALARMEN)
//
// TOKEN = ondertekend door de bot (bot/video3/alarmroute.py, zelfde sleutel-afleiding als het prijsalarm):
//   {s: "videoja", d: "2026-12-16", b: "ROM", n: "Rome", k: "ja"|"nee"}
// De Instagram-stap (18:05–20:35) leest de keuzes en zet de video in de wachtrij op 'wacht' of 'afgewezen'.
// Bron: vluchtdeals-bot/site_functions/ (de stap 'website' zet dit in vluchtdeals-site/functions/).

const API = "https://api.brevo.com/v3";
const CONTACT = "videoja@vluchtdeals.com";
const ATTR = "PRIJSALARMEN";
const enc = new TextEncoder();

function unb64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function hmacKey(apiKey) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("vd-prijsalarm-v1:" + apiKey));
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
}
async function verify(apiKey, token) {
  if (typeof token !== "string" || token.length > 1000 || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  let ok = false;
  try { ok = await crypto.subtle.verify("HMAC", await hmacKey(apiKey), unb64url(sig), enc.encode(body)); } catch (e) { return null; }
  if (!ok) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(unb64url(body)));
    if (o.s !== "videoja" || !/^\d{4}-\d{2}-\d{2}$/.test(o.d) || !/^[A-Z]{3}$/.test(o.b) || !["ja", "nee"].includes(o.k)) return null;
    return o;
  } catch (e) { return null; }
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function page(title, inner) {
  return new Response(`<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#0B1028;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
.k{max-width:420px;padding:32px 24px;text-align:center}h1{font-size:26px;margin:0 0 12px}p{font-size:17px;line-height:1.45;opacity:.9}
button{font:inherit;font-size:20px;font-weight:700;border:0;border-radius:14px;padding:16px 28px;margin-top:18px;cursor:pointer;width:100%}
.ja{background:#FFC53D;color:#0B1028}.nee{background:#fff;color:#0B1028}</style></head><body><div class="k">${inner}</div></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

async function opslaan(env, o) {
  const h = { "api-key": env.BREVO_API_KEY, accept: "application/json", "content-type": "application/json" };
  const r = await fetch(`${API}/contacts/${encodeURIComponent(CONTACT)}`, { headers: h });
  let oud = "";
  if (r.ok) { const d = await r.json(); oud = (d.attributes && d.attributes[ATTR]) || ""; }
  const regels = oud.split(";").filter((x) => x && !x.startsWith(`${o.d}|${o.b}|`));
  regels.push(`${o.d}|${o.b}|${o.k}`);
  const nieuw = regels.slice(-12).join(";");
  const w = await fetch(`${API}/contacts`, {
    method: "POST", headers: h,
    body: JSON.stringify({ email: CONTACT, attributes: { [ATTR]: nieuw }, updateEnabled: true }),
  });
  return w.ok || w.status === 204;
}

export async function onRequest({ request, env }) {
  if (!env.BREVO_API_KEY) return page("Even niet beschikbaar", "<h1>Even niet beschikbaar</h1><p>Probeer het zo opnieuw.</p>");
  const url = new URL(request.url);
  let t = url.searchParams.get("t");
  if (request.method === "POST") {
    const f = await request.formData().catch(() => null);
    t = f && f.get("t");
  }
  const o = await verify(env.BREVO_API_KEY, t);
  if (!o) return page("Link klopt niet", "<h1>Deze link klopt niet</h1><p>Gebruik de knop onder de video in Telegram.</p>");
  const naam = esc(o.n || o.b);
  if (request.method === "POST") {
    if (!(await opslaan(env, o))) return page("Niet gelukt", "<h1>Niet gelukt</h1><p>Opslaan lukte niet. Probeer het over een minuut opnieuw.</p>");
    return o.k === "ja"
      ? page("Goedgekeurd", `<h1>✅ Goedgekeurd</h1><p>De video van <b>${naam}</b> gaat vandaag om 18:30 online (Instagram + TikTok).</p><p>Je krijgt een bevestiging in Telegram zodra de bot hem oppakt (vanaf 18:05).</p>`)
      : page("Afgewezen", `<h1>❌ Afgewezen</h1><p>De video van <b>${naam}</b> wordt niet geplaatst.</p>`);
  }
  const ja = o.k === "ja";
  return page(ja ? "Video plaatsen?" : "Video afwijzen?", `<h1>${ja ? "Video plaatsen?" : "Video afwijzen?"}</h1>
<p>Deal-alarm-video <b>${naam}</b> (${esc(o.d)}).</p>
<form method="post" action="/api/videoja"><input type="hidden" name="t" value="${esc(t)}">
<button class="${ja ? "ja" : "nee"}">${ja ? "✅ Ja, plaats om 18:30" : "❌ Nee, niet plaatsen"}</button></form>`);
}
