// Runs inside the Search Console "Generative AI" report page (injected by background.js, page world).
// Google's own Export button needs a real mouse click, so this reads the report's four tables
// (Pages, Countries, Devices, Days), page by page, and rebuilds the same CSVs the export holds.
// Returns { ok, files: [{ name, text }] } or { ok: false, error }.
async function stlGaiScrape() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (el) => el.getClientRects().length > 0;
  const wait = async (fn, ms) => {
    const stop = Date.now() + ms;
    while (Date.now() < stop) {
      const v = fn();
      if (v) return v;
      await sleep(300);
    }
    return null;
  };
  const tabs = () => [...document.querySelectorAll('[role="tab"]')].filter(vis);
  const range = () => {
    const m = document.body.innerText.match(/(\d+)\s*[-–]\s*(\d+)\s*of\s*(\d+)/i);
    return m ? { from: +m[1], to: +m[2], total: +m[3] } : null;
  };
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  // "Nov 2, 2026" -> "2026-11-02" (no time zone shifts)
  const iso = (v) => {
    const m = v.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})$/);
    return m && MONTHS[m[1].toLowerCase()] ? `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : v;
  };
  const csv = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

  if (location.host === 'accounts.google.com') return { ok: false, error: 'Google is not signed in in this Chrome profile.' };
  const ready = await wait(() => tabs().length >= 4 && range(), 40000);
  if (!ready) {
    const text = document.body.innerText;
    if (/don.t have access|no access|request access|permission/i.test(text)) return { ok: false, error: 'This Chrome profile has no access to that Search Console property.' };
    if (/no data|not enough data|not available/i.test(text)) return { ok: false, error: 'Search Console has no generative AI report for this site yet.' };
    return { ok: false, error: 'The report did not load. Search Console may have changed.' };
  }

  const KINDS = [
    [/^pages$/i, 'Pages.csv', 'Top pages'],
    [/^countries$/i, 'Countries.csv', 'Country'],
    [/^devices$/i, 'Devices.csv', 'Device'],
    [/^days$/i, 'Chart.csv', 'Date'],
  ];
  const files = [];
  for (const [label, name, header] of KINDS) {
    const tab = tabs().find((t) => label.test(t.innerText.trim()));
    if (!tab) continue;
    tab.click();
    await sleep(1800);
    const rows = [];
    const seen = new Set();
    for (let page = 0; page < 80; page++) {
      for (const r of document.querySelectorAll('[role="row"], tr')) {
        if (!vis(r)) continue;
        const cells = [...r.querySelectorAll('[role="cell"], [role="gridcell"], td')].map((c) => c.innerText.trim()).filter(Boolean);
        const parts = cells.length >= 2 ? cells : r.innerText.trim().split(/\s+/).reduce((a, w, i, all) => (i === all.length - 1 ? [a.join(' '), w] : (a.push(w), a)), []);
        const impressions = Number(String(parts[parts.length - 1]).replace(/,/g, ''));
        const key = parts.slice(0, -1).join(' ').trim();
        if (!key || Number.isNaN(impressions) || /^(country|device|date|top pages|page)$/i.test(key)) continue;
        if (!seen.has(key)) {
          seen.add(key);
          rows.push([iso(key), impressions]);
        }
      }
      const at = range();
      if (!at || at.to >= at.total) break;
      const next = [...document.querySelectorAll('button,[role="button"]')].find((b) => /next page/i.test(b.getAttribute('aria-label') || b.innerText) && vis(b));
      if (!next) break;
      next.click();
      await wait(() => range() && range().from > at.from, 8000);
      await sleep(400);
    }
    files.push({ name, text: `${header},Impressions\n${rows.map(([k, n]) => `${csv(k)},${n}`).join('\n')}\n` });
  }
  return files.length ? { ok: true, files } : { ok: false, error: 'Found no report tables.' };
}
