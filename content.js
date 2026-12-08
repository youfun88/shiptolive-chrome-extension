// Bridge between the dashboard page and background.js. Runs on every admin.shiptolive.com page, so reaching Marketing through in-app links (no full page load) still finds the helper.
document.documentElement.dataset.stlBingPull = '1';
document.documentElement.dataset.stlHubspotPull = '1';
document.documentElement.dataset.stlGaiPull = '1';
document.documentElement.dataset.stlGscLinksPull = '1';
document.documentElement.dataset.stlGscIndex = '1';

// One page message type per job, each answered with its matching result type.
const JOBS = {
  'stl-bing-pull': { result: 'stl-bing-result', message: (d) => ({ siteUrl: d.siteUrl }) },
  'stl-gsclinks-pull': { result: 'stl-gsclinks-result', message: (d) => ({ gscLinksProperty: d.property }) },
  'stl-gscindex': { result: 'stl-gscindex-result', message: (d) => ({ indexProperty: d.property, indexUrl: d.url }) },
  'stl-gai-pull': { result: 'stl-gai-result', message: (d) => ({ gaiProperty: d.property }) },
  'stl-hubspot-pull': { result: 'stl-hubspot-result', message: (d) => ({ hubspot: d.inputs }) },
};

window.addEventListener('message', (e) => {
  const job = JOBS[e.data?.type];
  if (e.source !== window || e.origin !== location.origin || !job) return;
  chrome.runtime.sendMessage(job.message(e.data), (res) => {
    const result = chrome.runtime.lastError ? { ok: false, error: 'The helper did not answer. Reload this page and try again.' } : res;
    window.postMessage({ type: job.result, id: e.data.id, result }, location.origin);
  });
});
