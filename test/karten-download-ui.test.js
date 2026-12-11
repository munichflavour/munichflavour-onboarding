// Kartengenerator: "PDF downloaden" am Handy öffnet das Teilen-Menü (Speichern in Dateien), am PC der normale Download.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'tools', 'cocktailkarte', 'ui', 'index.html'), 'utf8');
const PDF = Buffer.from('%PDF-1.4\n% Testkarte\n%%EOF\n');
const BASE = 'http://karten.test/karten/';

const ENTWURF = {
  projekt: { id: 1, name: 'Testprojekt', nummer: 1, datum: '2026-12-31' },
  arten: [],
  entwuerfe: [{ karte: 'getraenke', titel: 'Cocktails', label: 'Cocktails', label2: 'Alkoholfrei', datei: 'Testkarte Cocktails.pdf',
    warnungen: [], items: [{ key: 'a', name: 'Testdrink', zutaten: 'Zutat', aktiv: true, quelle: 'stamm', alkoholfrei: false }] }],
};

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser.close(); });

async function openGenerator(contextOptions, initScript, { entwurf = ENTWURF, merken } = {}) {
  const context = await browser.newContext(contextOptions);
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let pdfRequests = 0;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^\/karten\//, '');
    const json = (body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/karten/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML });
    if (p === 'api/einstellungen') return json({ bearbeiten: true, web: true, plattform: 'linux' });
    if (p === 'api/anstehende') return json({ projekte: [] });
    if (p === 'api/stand') return json({});
    if (p === 'api/entwurf') return json(entwurf);
    if (p === 'api/merken' && merken) return merken(route);
    if (p === 'api/vorschau') return json({ png: '', anzahl: '1 Eintrag', warnungen: [], token: 'tok1', datei: 'Testkarte Cocktails.pdf' });
    if (p === 'api/pdf') {
      pdfRequests++;
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF,
        headers: { 'Content-Disposition': 'attachment; filename="karte.pdf"' } });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(BASE);
  await page.evaluate(() => { EINST = { bearbeiten: true, web: true }; return laden({ id: 1, name: 'Testprojekt' }); });
  const dl = page.getByRole('link', { name: 'PDF downloaden' });
  await page.locator('#dl0[aria-disabled="false"]').waitFor();
  return { context, page, dl, errors, pdfRequests: () => pdfRequests };
}

// Teilen-Menü des Handys nachgebildet: merkt sich, was geteilt wurde.
const fakeShare = () => {
  window.__geteilt = [];
  navigator.canShare = (data) => !!(data && data.files && data.files.length);
  navigator.share = async (data) => {
    if (!navigator.userActivation || !navigator.userActivation.isActive) throw new DOMException('keine Nutzeraktion', 'NotAllowedError');
    const f = data.files[0];
    window.__geteilt.push({ name: f.name, type: f.type, text: await f.text() });
  };
};

test('Kartengenerator am Handy: PDF downloaden öffnet das Teilen-Menü mit der PDF-Datei', async () => {
  const { context, page, dl, errors } = await openGenerator({ ...devices['iPhone 13'] }, fakeShare);
  try {
    await dl.click();
    await page.waitForFunction(() => window.__geteilt.length === 1);
    const [f] = await page.evaluate(() => window.__geteilt);
    assert.equal(f.name, 'Testkarte Cocktails.pdf');
    assert.equal(f.type, 'application/pdf');
    assert.match(f.text, /^%PDF-/);
    await page.locator('#erg0').getByText('Testkarte Cocktails.pdf').waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Kartengenerator am Handy: Teilen abgebrochen meldet nichts Falsches', async () => {
  const abort = () => {
    navigator.canShare = () => true;
    navigator.share = async () => { throw new DOMException('abgebrochen', 'AbortError'); };
  };
  const { context, page, dl, errors } = await openGenerator({ ...devices['iPhone 13'] }, abort);
  try {
    await dl.click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#erg0').textContent(), '');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Kartengenerator am PC: PDF downloaden lädt die Datei wie bisher herunter', async () => {
  const { context, page, dl, errors } = await openGenerator({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  try {
    const [download] = await Promise.all([page.waitForEvent('download'), dl.click()]);
    assert.equal(download.suggestedFilename(), 'Testkarte Cocktails.pdf');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

// Q5: „In die Stammliste gemerkt“ erst, wenn der Server das Speichern bestätigt; sonst seine Fehlermeldung.
const MIT_MERKEN = JSON.parse(JSON.stringify(ENTWURF));
MIT_MERKEN.entwuerfe[0].items[0] = { ...MIT_MERKEN.entwuerfe[0].items[0], quelle: 'rentman', merken: true };

test('Kartengenerator: Stammliste gemerkt erst nach Bestätigung des Servers', async () => {
  const anfragen = [];
  const merken = (route) => { anfragen.push(route.request().method()); return route.fulfill({ contentType: 'application/json', body: '{"gemerkt":1}' }); };
  const { context, page, dl, errors } = await openGenerator({ acceptDownloads: true, viewport: { width: 1280, height: 900 } }, null, { entwurf: MIT_MERKEN, merken });
  try {
    await Promise.all([page.waitForEvent('download'), dl.click()]);
    await page.locator('#erg0').getByText('wurden in die Stammliste gemerkt').waitFor();
    assert.deepEqual(anfragen, ['POST']);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Kartengenerator: Speichern in die Stammliste scheitert, Download klappt, Meldung des Servers erscheint', async () => {
  const merken = (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ fehler: 'Stammliste gerade gesperrt' }) });
  const { context, page, dl, errors } = await openGenerator({ acceptDownloads: true, viewport: { width: 1280, height: 900 } }, null, { entwurf: MIT_MERKEN, merken });
  try {
    const [download] = await Promise.all([page.waitForEvent('download'), dl.click()]);
    assert.equal(download.suggestedFilename(), 'Testkarte Cocktails.pdf');
    await page.locator('#erg0').getByText('Stammliste gerade gesperrt').waitFor();
    assert.equal(await page.locator('#erg0').getByText('wurden in die Stammliste gemerkt').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
