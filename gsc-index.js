// Runs inside Search Console (injected by background.js, page world). Search Console has no
// link straight to one page's inspection (its id is a session code), so this types the page
// address into the "Inspect any URL" box, as a person would, then presses Request indexing.
// Google has no API for "Request indexing" on normal pages, so this presses the page's own
// button, as a person would, and waits for Google's answer. English and 中文 Search Console.
// Returns { ok: true, status: 'requested' } or { ok: false, status: 'quota' | 'signin' | 'noaccess' | 'blocked' | 'changed' | 'timeout', error }.
async function stlRequestIndex(pageUrl) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = () => document.body.innerText;
  // Declared first: the box wait below already uses it (declaring it later threw on every page).
  const NOACCESS = /don.t have access|no access|URL not in property|沒有存取權|無權存取|不在這個資源/i;
  if (location.host === 'accounts.google.com') return { ok: false, status: 'signin', error: 'Google is not signed in in this Chrome profile.' };
  // Type the address into the inspect box and press Enter.
  const boxStop = Date.now() + 30000;
  let box = null;
  while (Date.now() < boxStop && !(box = [...document.querySelectorAll('input')].find((i) => /^(inspect any url|檢查.*網址)/i.test(i.getAttribute('aria-label') || '')))) {
    if (/don.t have access|no access|沒有存取權|無權存取/i.test(text())) return { ok: false, status: 'noaccess', error: 'This Chrome profile has no access to that Search Console property.' };
    await sleep(500);
  }
  if (NOACCESS.test(text())) return { ok: false, status: 'noaccess', error: 'The Google account in this Chrome profile has no access to this Search Console property. Open admin in the Chrome profile that owns it.' };
  if (!box) return { ok: false, status: 'changed', error: 'The URL inspection box did not appear. Search Console may have changed.' };
  box.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, pageUrl);
  box.dispatchEvent(new Event('input', { bubbles: true }));
  const enter = () => {
    for (const type of ['keydown', 'keypress', 'keyup']) box.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  };
  enter();
  // Wait until Search Console shows the inspection of THIS page, so the button pressed is this page's,
  // not a leftover from the overview. Press Enter again (or submit the form) if nothing happened.
  const shown = () => location.pathname.includes('/inspect') && text().includes(pageUrl) && /URL is (not )?on Google|URL is unknown|網址(不)?在 Google|Google 未收錄|已收錄/i.test(text());
  const showStop = Date.now() + 60000;
  let retried = false;
  while (Date.now() < showStop && !shown()) {
    await sleep(1000);
    if (NOACCESS.test(text())) return { ok: false, status: 'noaccess', error: 'The Google account in this Chrome profile has no access to this Search Console property. Open admin in the Chrome profile that owns it.' };
    if (!retried && Date.now() > showStop - 50000 && !location.pathname.includes('/inspect')) {
      retried = true;
      if (box.form) box.form.requestSubmit?.();
      else enter();
    }
  }
  if (!shown()) return { ok: false, status: 'changed', error: 'Search Console did not open the inspection for this page.' };
  const BUTTON = /^(request indexing|要求建立索引|請求建立索引)$/i;
  const findButton = () => [...document.querySelectorAll('[role=button], button')].find((b) => BUTTON.test((b.innerText || b.textContent || '').trim()) && b.offsetParent !== null);
  let btn = null;
  const stop = Date.now() + 60000;
  while (Date.now() < stop && !(btn = findButton())) {
    if (/don.t have access|no access|沒有存取權|無權存取/i.test(text())) return { ok: false, status: 'noaccess', error: 'This Chrome profile has no access to that Search Console property.' };
    await sleep(500);
  }
  if (!btn) return { ok: false, status: 'changed', error: 'The Request indexing button did not appear. Search Console may have changed.' };
  btn.click();
  const done = Date.now() + 150000;
  while (Date.now() < done) {
    await sleep(1000);
    const t = text();
    if (/indexing requested|已要求建立索引|已提出建立索引要求|要求已提交/i.test(t)) {
      const ok = [...document.querySelectorAll('[role=button], button')].find((b) => /^(got it|dismiss|知道了|我知道了|關閉|關閉對話方塊)$/i.test((b.innerText || '').trim()));
      if (ok) ok.click();
      return { ok: true, status: 'requested' };
    }
    if (/quota exceeded|超出配額|已超過配額|配額已用完/i.test(t)) return { ok: false, status: 'quota', error: "Google's daily limit for indexing requests is used up. Try again tomorrow." };
    if (/unusual traffic|captcha|not a robot|我不是機器人/i.test(t)) return { ok: false, status: 'blocked', error: 'Google asked to confirm you are not a robot. Finish it in Search Console.' };
  }
  return { ok: false, status: 'timeout', error: 'Google did not confirm in time. Check this page in Search Console.' };
}
