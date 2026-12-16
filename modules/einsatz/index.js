// Einsätze in der App (Entwurf docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md): Verfügbarkeitsanfragen
// aus Rentman beantworten, Pushes zur Einteilung, Einsatz absagen. Alles Neue nur für freigeschaltete Mitarbeiter
// (user_programs, Schlüssel „einsatz“); die Personalplanung bleibt in Rentman.
const { migrate } = require('./schema');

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

  const jobs = {
    async run() { return {}; },
    start() {},
  };
  app.locals.einsatzJobs = jobs;
  return { jobs, hooks, send, now, requireAuth, requireAdmin, isOwner };
}

module.exports = { mount, isPilot, pilotUsers, PILOT_DAYS };
