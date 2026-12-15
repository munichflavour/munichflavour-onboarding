// Routen der Projekte (am versteckten Router aus modules/betrieb/index.js, nur für den Entwickler-Admin).
// jetzt(): Uhr der App, in Tests über app.locals.betriebJetzt austauschbar.
const P = require('../projekte');
const B = require('../belegung');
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
    const liste = P.listProjekte(db, { q: typeof q === 'string' ? q : '', filter, statusId: idParam(status), jetzt: jetzt() });
    // Warnungen nur, wo kommende echte Projekte stehen (Testprojekte zählen nie in den echten Überbuchungen).
    if (['kommend', 'alle'].includes(filter || 'kommend')) {
      const w = B.warnungenJeProjekt(db, jetzt());
      liste.projekte.forEach((p) => { p.warnung = w.get(p.id) || { ueberbucht: 0, knapp: 0 }; });
    }
    res.json(liste);
  }));
  api.get('/ueberbuchungen', handle((req, res) => res.json(B.ueberbuchungen(db, jetzt()))));
  api.get('/projekte/listen', handle((req, res) => res.json(P.listen(db))));
  api.get('/projekte/:id', handle((req, res) => {
    const p = idParam(req.params.id) && P.getProjekt(db, idParam(req.params.id));
    if (!p) return res.status(404).json({ error: 'Projekt nicht gefunden.' });
    p.belegung = B.belegungFuerProjekt(db, p.id);
    // Ohne belegenden oder vormerkenden Status zählt das Projekt in keiner Belegung (die Seite sagt es dazu).
    p.belegtMaterial = !!p.status && [...B.BELEGT, ...B.VORGEMERKT].includes(p.status.name);
    p.offen = P.offenePunkte(p, p.belegung);
    res.json(p);
  }));

  // Testprojekte. Eine ungültige Nummer verhält sich wie eine unbekannte (404 mit Text).
  // Wer etwas ändert, steht im Verlauf (Name beim Speichern festgehalten, ohne vollen Namen der Benutzername).
  const werVon = (req) => {
    const u = db.prepare('SELECT id, username, full_name FROM users WHERE id = ?').get(req.session && req.session.userId);
    return u ? { id: u.id, name: u.full_name || u.username } : null;
  };
  const mitId = (text, fn) => handle((req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json({ error: text });
    res.json(fn(id, req.body || {}, werVon(req)) || { ok: true });
  });
  api.post('/projekte', handle((req, res) => res.json({ id: P.createTestProjekt(db, req.body || {}, werVon(req)) })));
  api.put('/projekte/:id', mitId('Projekt nicht gefunden.', (id, b, wer) => { P.updateTestProjekt(db, id, b, wer); }));
  api.delete('/projekte/:id', mitId('Projekt nicht gefunden.', (id) => { P.deleteTestProjekt(db, id); }));
  api.post('/projekte/:id/kopie', mitId('Projekt nicht gefunden.', (id, b, wer) => ({ id: P.kopiereProjekt(db, id, wer) })));
  api.post('/projekte/:id/gruppen', mitId('Projekt nicht gefunden.', (id, b, wer) => ({ id: P.addGruppe(db, id, b, wer) })));
  api.put('/projekt-gruppen/:id', mitId('Gruppe nicht gefunden.', (id, b, wer) => { P.updateGruppe(db, id, b, wer); }));
  api.delete('/projekt-gruppen/:id', mitId('Gruppe nicht gefunden.', (id, b, wer) => { P.deleteGruppe(db, id, wer); }));
  api.post('/projekt-gruppen/:id/material', mitId('Gruppe nicht gefunden.', (id, b, wer) => ({ id: P.addMaterial(db, id, b, wer) })));
  api.put('/projekt-material/:id', mitId('Position nicht gefunden.', (id, b, wer) => { P.updateMaterial(db, id, b, wer); }));
  api.delete('/projekt-material/:id', mitId('Position nicht gefunden.', (id, b, wer) => { P.deleteMaterial(db, id, wer); }));
}

module.exports = { register, idParam };
