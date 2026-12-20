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

// Chrome refuses tab changes for a moment while someone drags a tab ("Tabs cannot be edited right now"):
// wait a second and try again, up to 8 times, instead of failing the step (2026-12-20).
async function tabRetry(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 7 || !/cannot be edited right now/i.test(String(e?.message ?? e))) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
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
  const tab = await tabRetry(() => chrome.tabs.create({ url: `https://search.google.com/search-console/performance/search-analytics/ai?resource_id=${encodeURIComponent(property)}`, active: false }));
  try {
    await tabLoaded(tab.id);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['gai-pull.js'] });
    const run = chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: () => stlGaiScrape() });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), GAI_LIMIT_MS));
    const done = await Promise.race([run, timeout]);
    const result = done?.[0]?.result;
    return result ?? { ok: false, error: 'Search Console did not answer in time. Try again.' };
  } finally {
    await tabRetry(() => chrome.tabs.remove(tab.id)).catch(() => {});
  }
}

// Search Console's Links report has no API either: read the page, as a person would.
// It opens in a small window of its own, like Request indexing: in a hidden background tab Chrome
// stops drawing, Search Console never renders the report, and the dashboard gave up ("took too long").
const LINKS_LIMIT_MS = 100000; // tab load (30 s) + this stays under the dashboard's 170 s wait
async function pullGoogleLinks(property) {
  const win = await tabRetry(() => chrome.windows.create({ url: `https://search.google.com/search-console/links?resource_id=${encodeURIComponent(property)}`, type: 'popup', focused: true, width: 900, height: 760 }));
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
    await tabRetry(() => chrome.windows.remove(win.id)).catch(() => {});
  }
}

// "Request indexing" has no API for normal pages: open the page's URL inspection in a background
// tab, press the button (gsc-index.js) and wait for Google's answer. One page per message; the
// dashboard sends them one after another.
const INDEX_LIMIT_MS = 200000;
// It runs in a small window of its own that stays on screen: Chrome stops drawing hidden background
// tabs, and Search Console then never shows the inspection result (the old "didn't work" failures).
async function requestIndexing(property, url) {
  const win = await tabRetry(() => chrome.windows.create({ url: `https://search.google.com/search-console?resource_id=${encodeURIComponent(property)}`, type: 'popup', focused: true, width: 900, height: 760 }));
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
    await tabRetry(() => chrome.windows.remove(win.id)).catch(() => {});
    return result;
  } catch (e) {
    await tabRetry(() => chrome.windows.remove(win.id)).catch(() => {});
    throw e;
  }
}

// HubSpot's AI Search Grader has no API either: run it in a background tab, as a person would.
const GRADER = 'https://www.hubspot.com/ai-search-grader';
const GRADER_LIMIT_MS = 180000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function gradeOnHubspot(inputs) {
  const tab = await tabRetry(() => chrome.tabs.create({ url: GRADER, active: false }));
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
    await tabRetry(() => chrome.tabs.remove(tab.id)).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const from = sender.url ? new URL(sender.url) : null;
  const fromDashboard = from?.origin === 'https://admin.shiptolive.com';
  // The automatic run's page says it started or finished (see the schedule below).
  if (fromDashboard && msg?.autoEvent) {
    onAutoEvent(msg.autoEvent, msg.complete, sender.tab).then(() => reply({ ok: true })).catch(() => reply({ ok: false }));
    return true;
  }
  // A step of the automatic run while Yufan is back at the computer: refuse it, the run stops and
  // picks up the rest the next time the computer is idle. Clicks on the dashboard are never refused.
  if (fromDashboard && msg?.auto) {
    autoMayContinue().then((ok) => {
      if (!ok) return reply({ ok: false, status: 'paused', error: 'Paused: someone is using the computer. It continues the next time the computer is idle.' });
      route(msg, reply);
    });
    return true;
  }
  return route(msg, reply, fromDashboard);
});

function route(msg, reply, fromDashboard = true) {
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
}

// Automatic run (1.5.0, 2026-12-20). About every 3 days, when Chrome is open and nobody has touched
// the computer for 10 minutes, open the dashboard's helper-auto page in a small window. That page reads
// the site list from the admin and runs Copilot, Google link count, Request indexing and Google AI for
// each site with these same jobs (marked auto), saves the results as a click would, then says done and
// this closes the window. The windows Search Console needs must be on screen, which is why it waits for
// an idle computer. As soon as someone uses the computer again, the next auto step is refused ("paused")
// and the rest waits for the next idle stretch.
const ADMIN = 'https://admin.shiptolive.com';
const AUTO_ALARM = 'stl-auto';
const AUTO_EVERY_MS = 3 * 864e5;
const AUTO_RETRY_MS = 60 * 60000; // after a run that stopped part way or never started
const AUTO_IDLE_S = 600;
const AUTO_START_MS = 3 * 60000; // the page must say it started by then (else signed out or a page error)
const AUTO_MAX_MS = 90 * 60000; // close the run's window after this whatever happens

function ensureAutoAlarm() {
  chrome.alarms.get(AUTO_ALARM).then((a) => {
    if (!a) chrome.alarms.create(AUTO_ALARM, { delayInMinutes: 5, periodInMinutes: 10 });
  });
}
chrome.runtime.onInstalled.addListener(ensureAutoAlarm);
chrome.runtime.onStartup.addListener(ensureAutoAlarm);
ensureAutoAlarm();
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === AUTO_ALARM) autoTick().catch(() => {});
});

async function autoState() {
  return (await chrome.storage.local.get('auto')).auto ?? {};
}
async function setAutoState(patch) {
  await chrome.storage.local.set({ auto: { ...(await autoState()), ...patch } });
}
const computerIdle = async () => (await chrome.idle.queryState(AUTO_IDLE_S)) === 'idle';

async function autoTick() {
  const st = await autoState();
  const now = Date.now();
  if (st.running) {
    const age = now - st.running.at;
    if ((!st.running.started && age > AUTO_START_MS) || age > AUTO_MAX_MS) await endAuto(false);
    return;
  }
  if (st.lastDone && now - st.lastDone < AUTO_EVERY_MS) return;
  if (st.lastTry && now - st.lastTry < AUTO_RETRY_MS) return;
  if (!(await computerIdle())) return;
  await setAutoState({ lastTry: now, running: { at: now, windowId: null, started: false } });
  const win = await chrome.windows.create({ url: `${ADMIN}/marketing/helper-auto?helper=auto`, type: 'popup', focused: false, width: 560, height: 700 });
  await setAutoState({ running: { at: now, windowId: win.id, started: false } });
}

// Steps of the automatic run go on only while the computer is still idle.
async function autoMayContinue() {
  return computerIdle();
}

async function onAutoEvent(event, complete, tab) {
  const st = await autoState();
  if (event === 'started') {
    if (st.running) await setAutoState({ running: { ...st.running, started: true, windowId: st.running.windowId ?? tab?.windowId ?? null } });
    return;
  }
  // A run started by hand on that page also counts when it finished every site.
  if (event === 'done') await endAuto(!!complete, st.running ? 8000 : 0);
}

async function endAuto(complete, closeAfterMs = 0) {
  const st = await autoState();
  const winId = st.running?.windowId;
  await setAutoState({ running: null, ...(complete ? { lastDone: Date.now() } : {}) });
  if (winId == null) return;
  if (closeAfterMs) await sleep(closeAfterMs);
  await chrome.windows.remove(winId).catch(() => {});
}
