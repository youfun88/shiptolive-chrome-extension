// Runs on HubSpot's AI Search Grader, in the tab background.js opens. Fills the same form a
// person would, then reads the three scores off the results page. It only ever acts when
// background.js asks, so opening the grader yourself is unaffected.
const LABELS = { openai: /Powers ChatGPT/i, perplexity: /Real-Time AI-Powered/i, gemini: /Supports Google/i };

function readScores(company) {
  const text = document.body.innerText;
  if (!location.pathname.includes('/results') || !text.includes(company)) return null;
  const scores = {};
  for (const [engine, label] of Object.entries(LABELS)) {
    const at = text.search(label);
    const m = at >= 0 ? text.slice(at).match(/Overall Score:\s*(\d{1,3})/i) : null;
    if (!m) return null;
    scores[engine] = Number(m[1]);
  }
  return scores;
}

function fillAndSend(inputs) {
  const fields = { companyName: inputs.company, geography: inputs.location, productsServices: inputs.product, industry: inputs.industry };
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const [name, value] of Object.entries(fields)) {
    const el = document.querySelector(`input[name="${name}"]`);
    if (!el) return false;
    set.call(el, value);
    for (const type of ['input', 'change', 'blur']) el.dispatchEvent(new Event(type, { bubbles: true }));
  }
  const button = document.querySelector('input[type="submit"], button[type="submit"]');
  if (!button) return false;
  setTimeout(() => button.click(), 300);
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg?.hubspotStep) return false;
  const scores = readScores(msg.hubspotStep.company);
  if (scores) reply({ scores });
  else if (msg.fill && document.querySelector('input[name="companyName"]')) reply({ sent: fillAndSend(msg.hubspotStep) });
  else reply({ waiting: true });
  return false;
});
