// Routen für Abgleich, Stichprobe und Testprotokoll (am versteckten Router, nur für den Entwickler-Admin).
const A = require('../abgleich');
const { ImportError } = require('../import/fetch');

function register(api, { db, importer, app, jetzt = () => new Date() }) {
  let stichprobeLaeuft = false;
  api.get('/abgleich', (req, res) => res.json(A.abgleich(db, jetzt())));
  api.post('/abgleich/stichprobe', async (req, res, next) => {
    if (!importer.bereit()) return res.status(503).json({ error: 'Rentman ist nicht eingerichtet.' });
    if (importer.zustand.laeuft) return res.status(409).json({ error: 'Der Import läuft gerade. Bitte danach prüfen.' });
    if (stichprobeLaeuft) return res.status(409).json({ error: 'Die Stichprobe läuft schon.' });
    stichprobeLaeuft = true;
    try {
      const pause = app.locals.betriebImportPause === undefined ? 200 : app.locals.betriebImportPause;
      res.json(await A.stichprobe(db, importer.get, { pause }));
    } catch (err) {
      if (err instanceof ImportError) return res.status(502).json({ error: err.message });
      next(err);
    } finally { stichprobeLaeuft = false; }
  });
  const unbekannt = res => res.status(404).json({ error: 'Unbekanntes Testprotokoll.' });
  api.get('/testprotokoll/:nr', (req, res) => {
    if (!A.istProtokoll(req.params.nr)) return unbekannt(res);
    res.json(A.leseProtokoll(db, req.params.nr));
  });
  api.put('/testprotokoll/:nr', (req, res) => {
    const nr = req.params.nr;
    if (!A.istProtokoll(nr)) return unbekannt(res);
    const { key, erledigt } = req.body || {};
    if (typeof erledigt !== 'boolean' || typeof key !== 'string' || !A.setzeProtokoll(db, key, erledigt, jetzt(), nr)) {
      return res.status(400).json({ error: 'Unbekannter Punkt.' });
    }
    res.json(A.leseProtokoll(db, nr));
  });
}

module.exports = { register };
