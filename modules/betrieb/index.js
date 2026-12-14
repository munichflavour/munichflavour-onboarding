// Rentman-Ablösung im Schattenbetrieb (Konzept docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md).
// Phase 0: Zugang, Testkonto, gesperrte Sendefunktion, Bestandsaufnahme der Rentman-Daten.
// Phase 1: Import aus Rentman (import/), Kunden, Orte, Lager, Abgleich; Routen je Bereich in routes/.
// Phase 2a: Projekte mit Material, Testprojekte, Anzahl im Lager, Belegung und Überbuchungen.
// Alle Seiten (/betrieb) und Routen (/api/betrieb) sind nur für den Entwickler-Admin da. Für alle anderen steigt der
// Router mit next('router') aus: Sie bekommen dieselbe 404 wie für eine Adresse, die es nicht gibt.
const path = require('path');
const express = require('express');
const { migrate, getMeta, setMeta } = require('./schema');
const { getModus, isDeveloper, hasAccess } = require('./access');
const { createSender } = require('./send');
const { runBestand, reportText, BestandError } = require('./bestand');
const rentman = require('../catering/rentman');
const { createImporter } = require('./import/importer');
const { lager } = require('./import/lager');
const { kontakte } = require('./import/kontakte');
const { projekte } = require('./import/projekte');

const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

// Kachel auf der Admin-Startseite. Sie kommt nur über /api/me zum Entwickler: In public/ (für jeden ohne Anmeldung
// ladbar) steht weder der Name noch die Adresse des Bereichs (Test „keine öffentliche Datei verrät den Bereich“).
const KACHEL = { icon: 'clipboard', title: 'Projekte (Test)', text: 'Neue Bereiche im Schattenbetrieb, nur für die Entwicklung', href: '/betrieb/' };
const programsFor = (db, userId) => (isDeveloper(db, userId) ? [{ ...KACHEL }] : []);

function mount(app, db, { sendPushToUser }) {
  migrate(db);
  // In Tests über app.locals.betriebSendPush austauschbar (wie eventabschlussNotify).
  const sender = createSender({ db, sendPushToUser: (...args) => (app.locals.betriebSendPush || sendPushToUser)(...args) });
  const devOnly = (req, res, next) => (isDeveloper(db, req.session && req.session.userId) ? next() : next('router'));
  // Nichts aus diesem Bereich darf im Browser oder im Service Worker liegen bleiben: Sonst sähe die nächste Person
  // am selben Gerät ohne Netz die Seite. public/sw.js speichert Antworten mit „no-store“ grundsätzlich nicht.
  const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

  const page = express.Router();
  page.use(devOnly, noStore);
  page.use(express.static(path.join(__dirname, 'web'), { cacheControl: false, etag: false, lastModified: false }));
  app.use('/betrieb', page);

  const api = express.Router();
  api.use(devOnly, noStore);

  api.get('/status', (req, res) => res.json({ modus: getModus(db) }));

  api.get('/users', (req, res) => {
    const rows = db.prepare('SELECT id, full_name, role, is_test FROM users ORDER BY full_name COLLATE NOCASE, id').all();
    const users = rows.map(u => ({
      id: u.id, name: u.full_name, role: u.role, access: hasAccess(db, u.id), test: !!u.is_test, developer: isDeveloper(db, u.id),
    }));
    users.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id - b.id);
    res.json(users);
  });

  // { access?: boolean, test?: boolean }. Testkonto nur für Mitarbeiter; der Entwickler hat immer Zugang.
  api.put('/users/:id', (req, res) => {
    const id = /^\d+$/.test(req.params.id) ? Number(req.params.id) : null;
    const user = id && db.prepare('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!user) return res.status(404).json({ error: 'Konto nicht gefunden.' });
    const { access, test } = req.body || {};
    if ((access !== undefined && typeof access !== 'boolean') || (test !== undefined && typeof test !== 'boolean')) {
      return res.status(400).json({ error: 'Ungültige Angabe.' });
    }
    if (test === true && user.role !== 'employee') return res.status(400).json({ error: 'Nur Mitarbeiterkonten können Testkonto sein.' });
    db.transaction(() => {
      if (access === true) db.prepare('INSERT OR IGNORE INTO bt_access (user_id) VALUES (?)').run(id);
      if (access === false) db.prepare('DELETE FROM bt_access WHERE user_id = ?').run(id);
      if (test !== undefined) db.prepare('UPDATE users SET is_test = ? WHERE id = ?').run(test ? 1 : 0, id);
    })();
    res.json({ ok: true });
  });

  // Probe: prüft am echten Handy, dass Konten mit Zugang Nachrichten bekommen (und nur sie).
  api.post('/probe', async (req, res, next) => {
    try {
      const ids = db.prepare('SELECT id FROM users').all().map(u => u.id).filter(id => hasAccess(db, id));
      const r = await sender.send(ids, 'Probe-Nachricht', 'Der Schattenbetrieb kann dir Nachrichten schicken.', '/');
      res.json({ empfaenger: ids.length, gesendet: r.gesendet, fehler: r.fehler });
    } catch (err) { next(err); }
  });

  // ---- Bestandsaufnahme der Rentman-Daten (bestand.js): läuft im Hintergrund, der letzte Bericht steht in bt_meta ----
  const bestand = { laeuft: false, stand: null, fehler: null };
  api.get('/bestand', (req, res) => {
    const bericht = parse(getMeta(db, 'bestand'));
    res.json({ laeuft: bestand.laeuft, stand: bestand.stand, bericht, text: reportText(bericht), fehler: bestand.fehler });
  });
  api.post('/bestand', (req, res) => {
    if (!rentman.isConfigured()) return res.status(503).json({ error: 'Rentman ist nicht eingerichtet.' });
    if (bestand.laeuft) return res.status(409).json({ error: 'Die Bestandsaufnahme läuft schon.' });
    Object.assign(bestand, { laeuft: true, stand: null, fehler: null });
    // In Tests über app.locals.betriebRentmanGet austauschbar. Nur lesend.
    const get = (...args) => (app.locals.betriebRentmanGet || rentman.get)(...args);
    runBestand({ get, onProgress: path => { bestand.stand = path; } })
      .then(report => setMeta(db, 'bestand', JSON.stringify(report)))
      .catch((err) => {
        // Nur unsere eigenen Meldungen aus bestand.js, nie Adresse, Status oder Inhalt einer Anfrage.
        const known = err instanceof BestandError;
        const keeps = known && err.message !== 'Rentman hat den Zugang abgelehnt.' && getMeta(db, 'bestand') ? ' Der letzte Bericht bleibt stehen.' : '';
        bestand.fehler = known ? err.message + keeps : 'Die Bestandsaufnahme ist fehlgeschlagen. Bitte später erneut versuchen.';
        console.error('Bestandsaufnahme fehlgeschlagen:', known ? err.message : 'unbekannter Fehler');
      })
      .finally(() => { bestand.laeuft = false; bestand.stand = null; });
    res.status(202).json({ laeuft: true });
  });

  // ---- Phase 1: Import aus Rentman (nur lesend) ----
  const importer = createImporter({ db, app, teile: [lager, kontakte, projekte] });
  require('./routes/import').register(api, { db, importer });
  // Uhr der App; in Tests über app.locals.betriebJetzt austauschbar.
  const jetzt = () => app.locals.betriebJetzt || new Date();
  require('./routes/lager').register(api, { db, jetzt });
  require('./routes/kontakte').register(api, { db });
  require('./routes/abgleich').register(api, { db, importer, app, jetzt });
  // ---- Phase 2a: Projekte und Material ----
  require('./routes/projekte').register(api, { db, app, jetzt });

  app.use('/api/betrieb', api);
  return { sender, importer };
}

module.exports = { mount, programsFor };
