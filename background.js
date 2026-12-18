// Fetches the three Bing AI Performance CSVs with the signed-in Bing session, the same
// requests the report's own Download buttons make. Bing has no public API for this report,
// so these are its internal endpoints and may change.
const API = 'https://www.bing.com/webmasters';
const DAYS = 90;
const REPORTS = [
  ['citationstats/export', 'daily-totals.csv'],
  ['pages/stats/export', 'cited-pages.csv'],
  ['searchqueries/stats/export', 'grounding-queries.csv'],
];
const SIGN_IN = 'Bing is not signed in here. Open Bing Webmaster Tools in this Chrome profile, sign in, and try again.';

async function pull(siteUrl) {
  const token = await fetch(`${API}/auth/token`, { credentials: 'include' });
  const csrf = await token.text();
  if (!token.ok || csrf.length > 500 || csrf.includes('<')) return { ok: false, error: SIGN_IN };
  const end = new Date();
  const begin = new Date(end.getTime() - DAYS * 86400000);
  const body = JSON.stringify({
    SiteUrl: siteUrl,
    DateRange: { BeginTimeStamp: begin.toUTCString(), EndTimeStamp: end.toUTCString() },
    Query: '',
    Page: '',
  });
  const files = [];
  for (const [path, name] of REPORTS) {
    const res = await fetch(`${API}/api/aiperformance/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json, text/javascript, */*; q=0.01', 'Content-Type': 'application/json;charset=UTF-8', 'X-CSRF-Token': csrf },
      body,
    });
    const text = await res.text();
    if (res.status === 401) return { ok: false, error: SIGN_IN };
    if (!res.ok || !/csv/i.test(res.headers.get('content-type') ?? '')) {
      return { ok: false, error: `Bing refused ${name} (HTTP ${res.status}). Check this account can open ${siteUrl} in Bing Webmaster Tools.` };
    }
    files.push({ name, text });
  }
  // Pages and questions also per calendar month (2026-12-18), so the admin can show one month at a time.
  // Named "<file>@YYYY-MM.csv". A month Bing refuses is skipped; the 90-day files above still save.
  for (let m = new Date(Date.UTC(begin.getUTCFullYear(), begin.getUTCMonth(), 1)); m <= end; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
    const next = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
    const from = m < begin ? begin : m;
    const to = next > end ? end : new Date(next.getTime() - 1000);
    const ym = `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`;
    const mBody = JSON.stringify({ SiteUrl: siteUrl, DateRange: { BeginTimeStamp: from.toUTCString(), EndTimeStamp: to.toUTCString() }, Query: '', Page: '' });
    for (const [path, name] of REPORTS.slice(1)) {
      try {
        const res = await fetch(`${API}/api/aiperformance/${path}`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json, text/javascript, */*; q=0.01', 'Content-Type': 'application/json;charset=UTF-8', 'X-CSRF-Token': csrf },
          body: mBody,
        });
        if (res.ok && /csv/i.test(res.headers.get('content-type') ?? '')) files.push({ name: name.replace('.csv', `@${ym}.csv`), text: await res.text() });
      } catch {
        /* skip this month */
      }
    }
  }
  return { ok: true, files };
}

// Wait until a freshly opened tab has finished loading, so injected scripts are not wiped by the page load.
function tabLoaded(tabId, ms = 30000) {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }
    function onUpdated(id, info) {
      if (id === tabId && info.status === 'complete') done();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((t) => t.status === 'complete' && done()).catch(done);
  });
}

// Search Console's "Generative AI" report has no API either. Open it in a background tab with the
// signed-in Google session, read its tables (gai-pull.js), and hand back CSVs for the dashboard upload.
const GAI_LIMIT_MS = 150000;
async function pullGoogleAi(property) {
  const tab = await chrome.tabs.create({ url: `https://search.google.com/search-console/performance/search-analytics/ai?resource_id=${encodeURIComponent(property)}`, active: false });
  try {
    await tabLoaded(tab.id);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['gai-pull.js'] });
    const run = chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: () => stlGaiScrape() });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), GAI_LIMIT_MS));
    const done = await Promise.race([run, timeout]);
    const result = done?.[0]?.result;
    return result ?? { ok: false, error: 'Search Console did not answer in time. Try again.' };
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// Search Console's Links report has no API either: read the page, as a person would.
// It opens in a small window of its own, like Request indexing: in a hidden background tab Chrome
// stops drawing, Search Console never renders the report, and the dashboard gave up ("took too long").
const LINKS_LIMIT_MS = 100000; // tab load (30 s) + this stays under the dashboard's 170 s wait
async function pullGoogleLinks(property) {
  const win = await chrome.windows.create({ url: `https://search.google.com/search-console/links?resource_id=${encodeURIComponent(property)}`, type: 'popup', focused: true, width: 900, height: 760 });
  const tab = win.tabs[0];
  try {
    await tabLoaded(tab.id);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['gsc-links.js'] });
    const run = chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: () => stlGscLinks() });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), LINKS_LIMIT_MS));
    const done = await Promise.race([run, timeout]);
    const r = done?.[0];
    return r?.result ?? { ok: false, error: r?.error?.message ? `Search Console page error: ${r.error.message}` : 'Search Console did not answer in time. Try again.' };
  } finally {
    await chrome.windows.remove(win.id).catch(() => {});
  }
}

// "Request indexing" has no API for normal pages: open the page's URL inspection in a background
// tab, press the button (gsc-index.js) and wait for Google's answer. One page per message; the
// dashboard sends them one after another.
const INDEX_LIMIT_MS = 200000;
// It runs in a small window of its own that stays on screen: Chrome stops drawing hidden background
// tabs, and Search Console then never shows the inspection result (the old "didn't work" failures).
async function requestIndexing(property, url) {
  const win = await chrome.windows.create({ url: `https://search.google.com/search-console?resource_id=${encodeURIComponent(property)}`, type: 'popup', focused: true, width: 900, height: 760 });
  const tab = win.tabs[0];
  try {
    await tabLoaded(tab.id);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['gsc-index.js'] });
    const run = chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: (u) => stlRequestIndex(u), args: [url] });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), INDEX_LIMIT_MS));
    const done = await Promise.race([run, timeout]);
    const r = done?.[0];
    const result = r?.result ?? { ok: false, status: 'timeout', error: r?.error?.message ? `Search Console page error: ${r.error.message}` : 'Search Console did not answer in time.' };
    // Leave the tab open when Google wants a person (robot check), so it can be finished there.
    if (result.status === 'blocked') { await chrome.windows.update(win.id, { focused: true }).catch(() => {}); return result; }
    await chrome.windows.remove(win.id).catch(() => {});
    return result;
  } catch (e) {
    await chrome.windows.remove(win.id).catch(() => {});
    throw e;
  }
}

// HubSpot's AI Search Grader has no API either: run it in a background tab, as a person would.
const GRADER = 'https://www.hubspot.com/ai-search-grader';
const GRADER_LIMIT_MS = 180000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function gradeOnHubspot(inputs) {
  const tab = await chrome.tabs.create({ url: GRADER, active: false });
  try {
    let sent = false;
    const stopAt = Date.now() + GRADER_LIMIT_MS;
    while (Date.now() < stopAt) {
      await sleep(3000);
      // Throws until the tab's script has loaded, and again while the page changes.
      const step = await chrome.tabs.sendMessage(tab.id, { hubspotStep: inputs, fill: !sent }).catch(() => null);
      if (step?.scores) return { ok: true, scores: step.scores };
      if (step?.sent) sent = true;
    }
    return { ok: false, error: 'HubSpot did not finish within 3 minutes. Try again, or enter the scores by hand.' };
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const from = sender.url ? new URL(sender.url) : null;
  const fromDashboard = from?.origin === 'https://admin.shiptolive.com';
  if (fromDashboard && msg?.hubspot?.company) {
    gradeOnHubspot(msg.hubspot)
      .then(reply)
      .catch((e) => reply({ ok: false, error: `Could not run the grader: ${e.message}` }));
    return true;
  }
  if (fromDashboard && typeof msg?.gscLinksProperty === 'string' && /^(sc-domain:[a-z0-9.-]+|https:\/\/[^\s]+)$/i.test(msg.gscLinksProperty)) {
    pullGoogleLinks(msg.gscLinksProperty)
      .then(reply)
      .catch((e) => reply({ ok: false, error: `Could not read Search Console: ${e.message}` }));
    return true;
  }
  if (fromDashboard && typeof msg?.indexProperty === 'string' && /^(sc-domain:[a-z0-9.-]+|https:\/\/[^\s]+)$/i.test(msg.indexProperty) && typeof msg?.indexUrl === 'string' && msg.indexUrl.startsWith('https://')) {
    requestIndexing(msg.indexProperty, msg.indexUrl)
      .then(reply)
      .catch((e) => reply({ ok: false, status: 'error', error: `Could not open Search Console: ${e.message}` }));
    return true;
  }
  if (fromDashboard && typeof msg?.gaiProperty === 'string' && /^(sc-domain:[a-z0-9.-]+|https:\/\/[^\s]+)$/i.test(msg.gaiProperty)) {
    pullGoogleAi(msg.gaiProperty)
      .then(reply)
      .catch((e) => reply({ ok: false, error: `Could not read Search Console: ${e.message}` }));
    return true;
  }
  if (!fromDashboard || typeof msg?.siteUrl !== 'string' || !msg.siteUrl.startsWith('https://')) {
    reply({ ok: false, error: 'Request refused.' });
    return false;
  }
  pull(msg.siteUrl)
    .then(reply)
    .catch((e) => reply({ ok: false, error: `Could not reach Bing: ${e.message}` }));
  return true;
});
