// Stammdaten: Einheiten und Lieferanten.
// Paralleles Bearbeiten: Lieferanten tragen einen Versionszähler `rev`. Ein Speichern mit
// veraltetem `rev` wird mit 409 abgelehnt, damit keine Änderung unbemerkt überschrieben wird.
const express = require('express');
const V = require('../validate');
const { ApiError } = V;
const { UNITS } = require('../units');

const conflictChanged = what => new ApiError(409, `${what} wurde zwischenzeitlich von jemand anderem geändert. Bitte neu laden und die Änderung erneut vornehmen.`);

function createMasterdataRouter(db, audit) {
  const r = express.Router();

  // Einheiten mit Anzeigenamen für die Auswahllisten der Oberfläche
  r.get('/meta', (req, res) => {
    res.json({ units: Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [k, v.label])) });
  });

  // ---- Lieferanten ----
  const supplierOut = s => ({ id: s.id, name: s.name, contact: s.contact, note: s.note, archived: !!s.archived, rev: s.rev });
  r.get('/suppliers', (req, res) => {
    const all = req.query.archived === '1';
    res.json(db.prepare(`SELECT * FROM catering_suppliers ${all ? '' : 'WHERE archived = 0'} ORDER BY name COLLATE NOCASE`).all().map(supplierOut));
  });
  const supplierBody = b => ({ name: V.str(b.name, 'Name des Lieferanten', { required: true, max: 120 }),
    contact: V.str(b.contact, 'Kontaktdaten', { max: 500 }), note: V.str(b.note, 'Bemerkung', { max: 1000 }) });
  r.post('/suppliers', (req, res) => {
    const b = supplierBody(req.body);
    const info = db.prepare("INSERT INTO catering_suppliers (name, contact, note, updated_at) VALUES (?, ?, ?, datetime('now'))").run(b.name, b.contact, b.note);
    audit(req, 'lieferant', info.lastInsertRowid, 'angelegt', b);
    res.json(supplierOut(db.prepare('SELECT * FROM catering_suppliers WHERE id = ?').get(info.lastInsertRowid)));
  });
  r.put('/suppliers/:id', (req, res) => {
    const id = V.id(req.params.id, 'Lieferant');
    const b = supplierBody(req.body);
    const rev = V.id(req.body.rev, 'Versionsstand');
    const info = db.prepare("UPDATE catering_suppliers SET name = ?, contact = ?, note = ?, rev = rev + 1, updated_at = datetime('now') WHERE id = ? AND rev = ?")
      .run(b.name, b.contact, b.note, id, rev);
    if (!info.changes) {
      if (!db.prepare('SELECT 1 FROM catering_suppliers WHERE id = ?').get(id)) throw new ApiError(404, 'Lieferant nicht gefunden.');
      throw conflictChanged('Dieser Lieferant');
    }
    audit(req, 'lieferant', id, 'geändert', b);
    res.json(supplierOut(db.prepare('SELECT * FROM catering_suppliers WHERE id = ?').get(id)));
  });
  r.post('/suppliers/:id/archive', (req, res) => {
    const id = V.id(req.params.id, 'Lieferant');
    const archived = V.bool(req.body.archived) ? 1 : 0;
    const info = db.prepare("UPDATE catering_suppliers SET archived = ?, rev = rev + 1, updated_at = datetime('now') WHERE id = ?").run(archived, id);
    if (!info.changes) throw new ApiError(404, 'Lieferant nicht gefunden.');
    audit(req, 'lieferant', id, archived ? 'archiviert' : 'wiederhergestellt');
    res.json({ ok: true });
  });

  return r;
}

module.exports = { createMasterdataRouter };
