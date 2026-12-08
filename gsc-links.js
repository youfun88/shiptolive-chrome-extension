// Runs inside Search Console's "Links" report (injected by background.js, page world).
// Search Console has no API for links, so this reads what the page shows: total external links,
// the top linked pages, top linking sites and top linking text, as Google itself counts them.
// Returns { ok, external: { total, pages, sites, text }, internal: { total } } or { ok: false, error }.
async function stlGscLinks() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.host === 'accounts.google.com') return { ok: false, error: 'Google is not signed in in this Chrome profile.' };
  const stop = Date.now() + 40000;
  while (Date.now() < stop && !/External links/i.test(document.body.innerText)) await sleep(400);
  if (!/External links/i.test(document.body.innerText)) {
    if (/don.t have access|no access|request access|permission/i.test(document.body.innerText)) return { ok: false, error: 'This Chrome profile has no access to that Search Console property.' };
    return { ok: false, error: 'The Links report did not load. Search Console may have changed.' };
  }
  await sleep(800);
  const lines = document.body.innerText.split('\n').map((l) => l.replace(/[\u200b-\u200f\u00a0\ufeff]/g, '').trim()).filter(Boolean);
  const out = { external: { total: 0, pages: [], sites: [], text: [] }, internal: { total: 0 } };
  const num = (s) => Number(String(s).replace(/,/g, ''));
  let area = null;
  let part = null;
  let last = null;
  for (const line of lines) {
    if (/^External links$/i.test(line)) { area = 'external'; part = null; continue; }
    if (/^Internal links$/i.test(line)) { area = 'internal'; part = null; continue; }
    if (!area) continue;
    const total = line.match(/^Total\s+([\d,]+)$/i);
    if (total) { out[area].total = num(total[1]); continue; }
    if (/^Total$/i.test(line)) { part = 'total'; continue; }
    if (part === 'total' && /^[\d,]+$/.test(line)) { out[area].total = num(line); part = null; continue; }
    if (/^Top linked pages$/i.test(line)) { part = 'pages'; last = null; continue; }
    if (/^Top linking sites$/i.test(line)) { part = 'sites'; last = null; continue; }
    if (/^Top linking text$/i.test(line)) { part = 'text'; last = null; continue; }
    if (/^(MORE|EXPORT.*)$/i.test(line)) { last = null; continue; }
    if (area !== 'external' || !part || part === 'total') continue;
    if (part === 'text') { if (/[\p{L}\p{N}]/u.test(line)) out.external.text.push(line); continue; }
    const m = line.match(/^(\S+)\s+([\d,]+)$/);
    const item = (name, links) => (part === 'pages' ? { url: name, links } : { site: name, links });
    if (m) { out.external[part].push(item(m[1], num(m[2]))); last = null; }
    else if (/^[\d,]+$/.test(line) && last) { last.links = num(line); last = null; }
    else if (part !== 'pages' && !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(line)) continue;
    else { const it = item(line, 0); out.external[part].push(it); last = it; }
  }
  return { ok: true, ...out };
}
