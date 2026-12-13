// Routen für Abgleich, Stichprobe und Testprotokoll (am versteckten Router, nur für den Entwickler-Admin).
const A = require('../abgleich');
const { ImportError } = require('../import/fetch');

function register(api, { db, importer, app }) {
  let stichprobeLaeuft = false;
  api.get('/abgleich', (req, res) => res.json(A.abgleich(db)));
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
  api.get('/testprotokoll/1', (req, res) => res.json(A.leseProtokoll(db)));
  api.put('/testprotokoll/1', (req, res) => {
    const { key, erledigt } = req.body || {};
    if (typeof erledigt !== 'boolean' || typeof key !== 'string' || !A.setzeProtokoll(db, key, erledigt)) {
      return res.status(400).json({ error: 'Unbekannter Punkt.' });
    }
    res.json(A.leseProtokoll(db));
  });
}

module.exports = { register };
