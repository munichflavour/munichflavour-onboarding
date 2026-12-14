// Routen der Projekte (am versteckten Router aus modules/betrieb/index.js, nur für den Entwickler-Admin).
// jetzt(): Uhr der App, in Tests über app.locals.betriebJetzt austauschbar.
const P = require('../projekte');
const { LagerError } = require('../lager');

const idParam = v => (/^\d+$/.test(String(v)) ? Number(v) : null);

function register(api, { db, jetzt }) {
  const handle = fn => (req, res, next) => {
    try { fn(req, res); } catch (err) {
      if (err instanceof LagerError) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  };
  api.get('/projekte', handle((req, res) => {
    const { q, filter, status } = req.query;
    res.json(P.listProjekte(db, { q: typeof q === 'string' ? q : '', filter, statusId: idParam(status), jetzt: jetzt() }));
  }));
  api.get('/projekte/listen', handle((req, res) => res.json(P.listen(db))));
  api.get('/projekte/:id', handle((req, res) => {
    const p = idParam(req.params.id) && P.getProjekt(db, idParam(req.params.id));
    if (!p) return res.status(404).json({ error: 'Projekt nicht gefunden.' });
    res.json(p);
  }));
}

module.exports = { register, idParam };
