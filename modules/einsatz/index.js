// Verfügbarkeiten (nur für Admins, Entwurf docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md, Nachtrag):
// liest die Anfragen aus Rentman (Verfügbarkeit und Planungsentwurf) und zeigt je Projekt, wer kann, wer nicht und wer
// noch offen ist. Die App schreibt nichts nach Rentman und schickt keine Pushes; Mitarbeiter sehen davon nichts mehr
// (Rentman lässt über die Schnittstelle keine Einplanung zu, die Mitarbeiter-Seite wurde deshalb entfernt).
const { migrate } = require('./schema');
const defaultRentman = require('./rentman');
const { applyInvitations, ARTEN } = require('./invitations');
const O = require('./overview');

function mount(app, db, { requireAdmin, isOwner = () => false } = {}) {
  migrate(db);
  const now = () => (app.locals.einsatzNow || app.locals.eventabschlussNow || Date.now)();

  // Rentman-Zugang (nur lesen); in Tests ersetzt app.locals.einsatzRentman einzelne Aufrufe.
  const rentman = () => ({ ...defaultRentman, ...(app.locals.einsatzRentman || {}) });
  const ownerOnly = (req, res, next) => (isOwner(req.session.userId) ? next() : res.status(403).json({ error: 'Nur für den Inhaber.' }));
  const rentmanFail = (res, err) => res.status(err.status === 503 ? 503 : 502)
    .json({ error: err.status === 503 ? 'Rentman ist nicht eingerichtet.' : `Rentman: ${err.message}${err.detail ? ` (${err.detail})` : ''}` });

  // „Rentman-Verbindung prüfen“: Was liefert Rentman an Einladungen? Nur Anzahlen und Feldnamen, keine Namen oder Texte.
  app.get('/api/admin/einsatz/diagnose', requireAdmin, ownerOnly, async (req, res) => {
    try {
      const rows = await rentman().fetchInvitations();
      const arten = {};
      const felder = new Set();
      for (const r of rows) { arten[r.type || 'unbekannt'] = (arten[r.type || 'unbekannt'] || 0) + 1; Object.keys(r).forEach(k => felder.add(k)); }
      const avail = rows.filter(r => ARTEN.has(r.type));
      const crewIds = new Set(db.prepare('SELECT rentman_crew_id c FROM users WHERE rentman_crew_id IS NOT NULL AND left_at IS NULL').all().map(r => r.c));
      res.json({ arten, felder: [...felder].sort(),
        verfuegbarkeit: { anzahl: avail.length, mitFunktion: avail.filter(r => r.function).length,
          mitAppKonto: avail.filter(r => crewIds.has(defaultRentman.idOf(r.crewmember))).length } });
    } catch (err) { rentmanFail(res, err); }
  });

  app.get('/api/admin/einsatz/uebersicht', requireAdmin, (req, res) => {
    res.json({ projects: O.overview(db, now()), owner: !!isOwner(req.session.userId) });
  });

  async function readInvitations(t) {
    const R = rentman();
    let rows;
    try { rows = await R.fetchInvitations(); } catch (err) {
      console.error('Einsatz: Einladungen nicht lesbar, Status', err.status || 'unbekannt');
      return;
    }
    await applyInvitations(db, rows, t, { fn: id => R.fetchFunction(id), project: id => R.fetchProject(id) });
  }

  const jobs = {
    async run() { await readInvitations(now()); return {}; },
    start() {
      const tick = () => jobs.run().catch(err => console.error('Einsatz: Lauf fehlgeschlagen', err.message));
      tick();
      setInterval(tick, 5 * 60 * 1000).unref();
    },
  };
  app.locals.einsatzJobs = jobs;
  return { jobs };
}

module.exports = { mount };
