// Routen für Kunden und Orte (am versteckten Router aus modules/betrieb/index.js, nur für den Entwickler-Admin).
const K = require('../kontakte');
const { LagerError } = require('../lager');

const idParam = v => (/^\d+$/.test(String(v)) ? Number(v) : null);
const NICHT_GEFUNDEN = { error: 'Kontakt nicht gefunden.' };

function register(api, { db }) {
  const handle = fn => (req, res, next) => {
    try { fn(req, res); } catch (err) {
      if (err instanceof LagerError) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  };
  api.get('/kontakte', handle((req, res) => {
    const { liste, q, filter } = req.query;
    res.json(K.listKontakte(db, { liste, q: typeof q === 'string' ? q : '', filter }));
  }));
  api.get('/kontakte/:id', handle((req, res) => {
    const k = idParam(req.params.id) && K.getKontakt(db, idParam(req.params.id));
    if (!k) return res.status(404).json(NICHT_GEFUNDEN);
    res.json(k);
  }));
  api.get('/doppelte', handle((req, res) => res.json(K.doppelte(db))));
  api.post('/kontakte', handle((req, res) => res.json({ id: K.createTestKontakt(db, req.body) })));
  api.post('/kontakte/:id/ansprechpartner', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json(NICHT_GEFUNDEN);
    res.json({ id: K.createTestAnsprechpartner(db, id, req.body) });
  }));
  api.put('/kontakte/:id', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json(NICHT_GEFUNDEN);
    K.updateTestKontakt(db, id, req.body);
    res.json({ ok: true });
  }));
  api.delete('/kontakte/:id', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json(NICHT_GEFUNDEN);
    K.deleteTestKontakt(db, id);
    res.json({ ok: true });
  }));
}

module.exports = { register };
