const { chromium } = require('playwright');
const fs = require('fs');
const bg = 'data:image/png;base64,' + fs.readFileSync(__dirname + '/bilder/portal-a-viewport-mobil-dunkel.png').toString('base64');
const base = `*{box-sizing:border-box;margin:0}body{width:390px;height:844px;position:relative;overflow:hidden;font:15px/1.3 Helvetica,Arial,sans-serif;background:#000}
.bg{position:absolute;inset:0;background:url(${bg}) top/390px auto no-repeat}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.45)}
.hl{outline:3px solid #f3bc66;outline-offset:-3px;border-radius:10px}`;
const ios = `<style>${base}
.sheet{position:absolute;left:8px;right:8px;bottom:84px;background:#2c2c2e;border-radius:14px;color:#fff;overflow:hidden}
.sheet div{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-top:1px solid #3a3a3c}
.sheet div:first-child{border-top:0}.sheet span.i{opacity:.8}
.bar{position:absolute;left:0;right:0;bottom:0;height:78px;background:#1c1c1e;border-top:1px solid #333;color:#0a84ff;display:flex;justify-content:space-around;align-items:center;padding-bottom:18px;font-size:22px}
.url{position:absolute;left:12px;right:12px;bottom:84px}
.share{width:40px;height:40px;display:flex;align-items:center;justify-content:center}</style>
<div class="bg"></div><div class="dim"></div>
<div class="sheet"><div>Kopieren<span class="i">⧉</span></div><div>Zur Leseliste<span class="i">◯◯</span></div>
<div class="hl"><b>Zum Home-Bildschirm</b><span class="i">⊞</span></div><div>Lesezeichen hinzufügen<span class="i">☐</span></div></div>
<div class="bar"><span>‹</span><span>›</span><span class="share hl"><svg width="24" height="26" viewBox="0 0 24 26" fill="none" stroke="#0a84ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v14M7 7l5-5 5 5"/><path d="M5 11H3v13h18V11h-2"/></svg></span><span>☐</span><span>⧉</span></div>`;
const android = `<style>${base}
.top{position:absolute;left:0;right:0;top:0;height:56px;background:#202124;display:flex;align-items:center;padding:0 8px 0 12px;gap:8px}
.top .u{flex:1;background:#3c4043;color:#e8eaed;border-radius:20px;padding:9px 14px;font-size:14px}
.dots{width:40px;height:40px;display:flex;align-items:center;justify-content:center;color:#e8eaed;font-size:22px;font-weight:bold}
.bg{top:56px}
.menu{position:absolute;right:6px;top:52px;width:230px;background:#303134;color:#e8eaed;border-radius:6px;padding:6px 0;box-shadow:0 6px 20px rgba(0,0,0,.6)}
.menu div{padding:13px 16px}</style>
<div class="bg"></div><div class="dim"></div>
<div class="top"><span class="u">Mitarbeiterportal</span><span class="dots hl">⋮</span></div>
<div class="menu"><div>Neuer Tab</div><div>Verlauf</div><div>Lesezeichen</div><div class="hl"><b>App installieren</b></div><div>Teilen …</div></div>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  for (const [n, h] of [['ios', ios], ['android', android]]) { await p.setContent(h); await p.screenshot({ path: __dirname + `/bilder/mock-${n}.png` }); }
  await b.close();
})();
