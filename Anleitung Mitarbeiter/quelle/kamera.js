// Gemeinsame Kamera für die Screenshot-Skripte (design-review). Gleiche Datei im Portal-Repository.
// Feste Uhrzeit im Browser, Service Worker blockiert, Animationen aus, Darstellung über das Cookie mf_theme.
const fs = require('node:fs');
const path = require('node:path');

const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  mobil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const THEMES = { dunkel: 'dark', hell: 'light' };

const NO_MOTION_CSS = `*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
  html { scroll-behavior: auto !important; }`;

// Neuer Browser-Kontext für eine Größe und eine Darstellung. baseUrl: Adresse, für die das Cookie gilt.
async function newContext(browser, { size, theme, baseUrl, fixedNow, headers }) {
  const v = VIEWPORTS[size];
  const context = await browser.newContext({
    ...v, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce', locale: 'de-DE', timezoneId: 'Europe/Berlin',
    extraHTTPHeaders: headers || {},
  });
  await context.addCookies([{ name: 'mf_theme', value: THEMES[theme], url: baseUrl }]);
  await context.addInitScript(({ iso, css }) => {
    const RealDate = Date;
    const fixed = new RealDate(iso).getTime();
    const start = RealDate.now();
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(fixed + (RealDate.now() - start)); else super(...args); }
      static now() { return fixed + (RealDate.now() - start); }
    }
    window.Date = FakeDate;
    const add = () => {
      if (document.getElementById('design-review-no-motion')) return;
      const st = document.createElement('style');
      st.id = 'design-review-no-motion';
      st.textContent = css;
      (document.head || document.documentElement).appendChild(st);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
  }, { iso: fixedNow, css: NO_MOTION_CSS });
  return context;
}

// Wartet, bis die Seite fertig aussieht: Netzwerk ruhig, Schriften geladen, keine sichtbaren Ladekreise oder "Lädt".
async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForFunction(() => {
    const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const spinners = [...document.querySelectorAll('.spinner, .loading, .view-loading, [aria-busy="true"]')].filter(visible);
    const texts = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /^\s*(Lädt|Wird geladen|Lade)\b/.test(e.textContent || '') && visible(e));
    return spinners.length === 0 && texts.length === 0;
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(250);
}

// Ganze Seite fotografieren. Rückgabe: Dateiname.
// Optional Barrierefreiheit prüfen: DR_AXE=<ergebnisdatei.jsonl> und DR_AXE_JS=<pfad zu axe.min.js> (axe-core,
// nicht Teil der App). Je Bild eine Zeile mit den Verstößen nach WCAG 2.1 AA.
async function shoot(page, dir, file) {
  fs.mkdirSync(dir, { recursive: true });
  await settle(page);
  await page.screenshot({ path: path.join(dir, file), fullPage: true, animations: 'disabled', caret: 'hide' });
  if (process.env.DR_AXE && process.env.DR_AXE_JS) await axeCheck(page, file).catch((e) => console.log('axe:', file, e.message));
  return file;
}

async function axeCheck(page, file) {
  await page.addScriptTag({ path: process.env.DR_AXE_JS });
  const res = await page.evaluate(() => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
  const violations = res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), summary: n.failureSummary })), count: v.nodes.length }));
  fs.appendFileSync(process.env.DR_AXE, JSON.stringify({ file, violations }) + '\n');
}

const fileName = (app, seite, size, theme) => `${app}-${seite}-${size}-${theme}.png`;

module.exports = { VIEWPORTS, THEMES, newContext, settle, shoot, fileName };
