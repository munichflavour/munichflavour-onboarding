// Routen des Lagers (am versteckten Router aus modules/betrieb/index.js, nur für den Entwickler-Admin).
const L = require('../lager');
const B = require('../belegung');

const idParam = v => (/^\d+$/.test(String(v)) ? Number(v) : null);

function register(api, { db, jetzt = () => new Date() }) {
  const handle = fn => (req, res, next) => {
    try { fn(req, res); } catch (err) {
      if (err instanceof L.LagerError) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  };
  api.get('/lager/ordner', handle((req, res) => res.json(L.listOrdner(db))));
  api.get('/lager/steuerklassen', handle((req, res) => res.json(L.listSteuerklassen(db))));
  api.get('/artikel', handle((req, res) => {
    const { q, ordner, art, filter, archiv } = req.query;
    res.json(L.listArtikel(db, { q: typeof q === 'string' ? q : '', ordnerId: idParam(ordner), art, filter, archiv: archiv === '1' }));
  }));
  api.get('/artikel/:id', handle((req, res) => {
    const a = idParam(req.params.id) && L.getArtikel(db, idParam(req.params.id));
    if (!a) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    res.json(a);
  }));
  api.get('/art-pruefen', handle((req, res) => res.json(L.artPruefen(db))));
  api.put('/art-regeln', handle((req, res) => {
    const { ziel, id, art } = req.body || {};
    L.setArtRegel(db, { ziel, id: idParam(id), art: art === undefined ? null : art });
    res.json({ ok: true });
  }));
  // Anzahl im Lager (nur Mietmaterial); null löscht die Angabe der App.
  api.put('/artikel/:id/anzahl', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    L.setAnzahl(db, id, (req.body || {}).anzahl);
    res.json({ ok: true });
  }));
  api.get('/ohne-anzahl', handle((req, res) => res.json(B.ohneAnzahl(db, jetzt()))));
  api.post('/artikel', handle((req, res) => res.json({ id: L.createTestArtikel(db, req.body) })));
  api.put('/artikel/:id', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    L.updateTestArtikel(db, id, req.body);
    res.json({ ok: true });
  }));
  api.delete('/artikel/:id', handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    L.deleteTestArtikel(db, id);
    res.json({ ok: true });
  }));
}

module.exports = { register };
