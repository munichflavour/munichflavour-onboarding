const { chromium } = require('playwright');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const DIR = path.resolve(__dirname, '..');
const NAME = 'Munich_Flavour_Mitarbeiterportal_Anleitung';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto(pathToFileURL(path.join(DIR, NAME + '.html')).href);
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: path.join(DIR, NAME + '.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
})();
