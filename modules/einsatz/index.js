// Einsätze in der App (Entwurf docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md): Verfügbarkeitsanfragen
// aus Rentman beantworten, Pushes zur Einteilung, Einsatz absagen. Alles Neue nur für freigeschaltete Mitarbeiter
// (user_programs, Schlüssel „einsatz“); die Personalplanung bleibt in Rentman.
const { migrate } = require('./schema');
const defaultRentman = require('./rentman');

const PILOT_DAYS = 90;

// Freigeschaltet: Mitarbeiterkonto, nicht ausgeschieden, Programm „einsatz“. Admins nie (Entscheidung des Inhabers).
function isPilot(db, userId) {
  return !!db.prepare(`SELECT 1 FROM users u JOIN user_programs p ON p.user_id = u.id AND p.program = 'einsatz'
    WHERE u.id = ? AND u.role = 'employee' AND u.left_at IS NULL`).get(userId);
}
const pilotUsers = db => db.prepare(`SELECT u.id, u.full_name name, u.rentman_crew_id crewId FROM users u
  JOIN user_programs p ON p.user_id = u.id AND p.program = 'einsatz' WHERE u.role = 'employee' AND u.left_at IS NULL ORDER BY u.id`).all();

function mount(app, db, { requireAuth, requireAdmin, push = {}, isOwner = () => false } = {}) {
  migrate(db);
  const now = () => (app.locals.einsatzNow || app.locals.eventabschlussNow || Date.now)();
  // to: 'admins' oder { user: id }. In Tests fängt app.locals.einsatzPush alle Meldungen ab.
  const send = (to, title, body, url) => {
    const test = app.locals.einsatzPush;
    const fn = test ? () => test(to, title, body, url)
      : to === 'admins' ? () => push.admins && push.admins(title, body, url)
        : () => push.user && push.user(to.user, title, body, url);
    return Promise.resolve().then(fn).catch(err => console.error('Einsatz: Push fehlgeschlagen', err.message));
  };

  // Für /api/eventabschluss/mine und die Erinnerungen des Eventabschlusses.
  const hooks = {
    mineOptions(userId) {
      if (!isPilot(db, userId)) return null;
      return { days: PILOT_DAYS, hide: new Set() };
    },
    cancelled() { return false; },
  };

  // Rentman-Zugang; in Tests ersetzt app.locals.einsatzRentman einzelne Aufrufe.
  const rentman = () => ({ ...defaultRentman, ...(app.locals.einsatzRentman || {}) });
  const ownerOnly = (req, res, next) => (isOwner(req.session.userId) ? next() : res.status(403).json({ error: 'Nur für den Inhaber.' }));
  const rentmanFail = (res, err) => res.status(err.status === 503 ? 503 : 502)
    .json({ error: err.status === 503 ? 'Rentman ist nicht eingerichtet.' : `Rentman: ${err.message}${err.detail ? ` (${err.detail})` : ''}` });

  // Schritt 0: Was liefert Rentman an Einladungen? Nur Anzahlen und Feldnamen, keine Namen oder Texte.
  app.get('/api/admin/einsatz/diagnose', requireAdmin, ownerOnly, async (req, res) => {
    try {
      const rows = await rentman().fetchInvitations();
      const arten = {};
      const felder = new Set();
      for (const r of rows) { arten[r.type || 'unbekannt'] = (arten[r.type || 'unbekannt'] || 0) + 1; Object.keys(r).forEach(k => felder.add(k)); }
      const avail = rows.filter(r => r.type === 'availability');
      const crewIds = new Set(db.prepare('SELECT rentman_crew_id c FROM users WHERE rentman_crew_id IS NOT NULL AND left_at IS NULL').all().map(r => r.c));
      res.json({ arten, felder: [...felder].sort(),
        verfuegbarkeit: { anzahl: avail.length, mitFunktion: avail.filter(r => r.function).length,
          mitAppKonto: avail.filter(r => crewIds.has(defaultRentman.idOf(r.crewmember))).length },
        testpersonen: pilotUsers(db).length });
    } catch (err) { rentmanFail(res, err); }
  });

  // Schritt 0: Darf die App Verfügbarkeiten schreiben? Eintrag in der Vergangenheit bei der ersten Testperson anlegen,
  // in Rentman wiederfinden und gleich wieder löschen.
  app.post('/api/admin/einsatz/diagnose/schreibtest', requireAdmin, ownerOnly, async (req, res) => {
    const pilot = pilotUsers(db).find(u => u.crewId);
    if (!pilot) return res.status(409).json({ error: 'Erst eine Testperson freischalten, die mit Rentman verbunden ist.' });
    const steps = [];
    const R = rentman();
    let id = null;
    try {
      id = (await R.createAvailability(pilot.crewId, { start: '2000-01-01T09:00:00.000Z', end: '2000-01-01T10:00:00.000Z', status: 'O',
        remark: 'Prüfung der Munich-Flavour-App, wird sofort gelöscht' })).id;
      steps.push({ schritt: 'anlegen', ok: true });
      const list = await R.listAvailability(pilot.crewId);
      steps.push({ schritt: 'wiederfinden', ok: list.some(r => String(r.id) === String(id)) });
      await R.deleteAvailability(id);
      steps.push({ schritt: 'löschen', ok: true });
    } catch (err) {
      steps.push({ schritt: id ? 'nach dem Anlegen' : 'anlegen', ok: false, fehler: `${err.message}${err.detail ? ` (${err.detail})` : ''}` });
    }
    res.json({ ok: steps.every(s => s.ok) && steps.length === 3, steps });
  });

  const jobs = {
    async run() { return {}; },
    start() {},
  };
  app.locals.einsatzJobs = jobs;
  return { jobs, hooks, send, now, requireAuth, requireAdmin, isOwner };
}

module.exports = { mount, isPilot, pilotUsers, PILOT_DAYS };
