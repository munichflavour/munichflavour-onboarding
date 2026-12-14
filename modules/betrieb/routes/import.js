// Routen des Imports (am versteckten Router aus modules/betrieb/index.js, nur für den Entwickler-Admin).
const parse = (text) => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

function register(api, { db, importer }) {
  api.get('/import', (req, res) => {
    const laeufe = db.prepare('SELECT id, begonnen_am, beendet_am, ergebnis, fehler, zahlen FROM bt_import_laeufe ORDER BY id DESC LIMIT 20').all()
      .map(l => ({ id: l.id, begonnenAm: l.begonnen_am, beendetAm: l.beendet_am, ergebnis: l.ergebnis, fehler: l.fehler, zahlen: parse(l.zahlen) }));
    const { laeuft, stand, fehler } = importer.zustand;
    res.json({ laeuft, stand, fehler, laeufe });
  });
  api.post('/import', (req, res) => {
    if (!importer.bereit()) return res.status(503).json({ error: 'Rentman ist nicht eingerichtet.' });
    // { voll: true }: „Alles neu lesen“, auch unverändertes Material vergangener Projekte.
    if (!importer.starten({ voll: (req.body || {}).voll === true })) return res.status(409).json({ error: 'Der Import läuft schon.' });
    res.status(202).json({ laeuft: true });
  });
}

module.exports = { register };
