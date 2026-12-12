const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 1600 } });
  await p.setContent(`<body style="margin:0;background:radial-gradient(circle at 40% 40%,#4a3a2c,#1d1611);height:1600px;display:flex;align-items:center;justify-content:center">
  <div style="transform:rotate(-4deg);background:#fbfaf6;width:620px;padding:60px 50px;font:26px/1.55 'Courier New',monospace;color:#222;box-shadow:0 20px 50px rgba(0,0,0,.6)">
  <div style="text-align:center;font-weight:bold;font-size:32px">GETRÄNKEMARKT BEISPIEL</div><div style="text-align:center">Musterstraße 1, 80331 München</div><br>
  <div>Limetten 2 kg ........ 7,98</div><div>Rohrzucker .......... 2,49</div><div>Minze 3 Bund ........ 4,47</div><div>Eiswürfel 4x2 kg .... 9,96</div><div>Tonic Water 12x ..... 14,28</div><br>
  <div style="font-weight:bold">SUMME EUR ........... 39,18</div><div>MwSt 19% enthalten</div><br><div style="text-align:center">Vielen Dank für Ihren Einkauf</div><div style="text-align:center">07.12.2026  10:42</div></div></body>`);
  await p.screenshot({ path: __dirname + '/beleg-foto.jpg', quality: 90 }); await b.close();
})();
