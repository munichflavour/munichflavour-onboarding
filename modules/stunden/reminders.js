// Erinnerung „Stunden eintragen“ per Push, je Person, Projekt und Tag höchstens einmal (Tabelle st_push).
// Fällig ab 10:00 Berliner Zeit am Tag nach dem Ende der Einteilung, bis 7 Tage nach dem Ende.
// Nur für Personen, die die Stunden sehen, ohne Event-Eintrag und ohne Ausblenden; bei Schalter an erst ab dem Tag des Einschaltens.
// Gemerkt wird nur, was mindestens ein Gerät erreicht hat; sonst versucht es der nächste Lauf erneut.
const { berlin, berlinMs, addDays } = require('../eventabschluss/logic');

const DAY_MS = 86400000;
const DUE_DAYS = 7;
const DUE_HM = '10:00';
const INTERVAL_MS = 15 * 60 * 1000;
const FIRST_RUN_MS = 60 * 1000;

// Ergebnis { gesendet, fehler } von sendPushToUser; Fehler ergeben undefined.
const delivered = result => Boolean(result && result.gesendet > 0);

// send(userId, title, body, url) liefert das Ergebnis der Zustellung (auch als Promise). now(): Uhr in ms.
function createReminders(db, { store, now, send }) {
  const sent = db.prepare('SELECT 1 FROM st_push WHERE user_id = ? AND project_id = ? AND day = ?');
  const remember = db.prepare('INSERT OR IGNORE INTO st_push (user_id, project_id, day) VALUES (?, ?, ?)');
  let running = false;

  // Einteilungen, deren Erinnerung gerade fällig ist (je Projekt und Tag des Beginns zusammengefasst; eine noch
  // laufende Schicht am selben Tag schiebt das Ende und damit die Erinnerung hinaus).
  // Bei Schalter an nur Einteilungen, die am Tag des Einschaltens oder später enden (store.reminderFloor).
  const dueFor = (userId, nowMs) => {
    const floor = store.reminderFloor(userId);
    return store.assignmentGroups(userId, (s, e) => e > nowMs - DUE_DAYS * DAY_MS && (!floor || berlin(e).day >= floor))
      .filter(g => nowMs >= berlinMs(addDays(berlin(g.e).day, 1), DUE_HM) && nowMs < g.e + DUE_DAYS * DAY_MS);
  };

  async function run() {
    if (running) return 0;
    running = true;
    let n = 0;
    try {
      const nowMs = now();
      const users = db.prepare("SELECT id FROM users WHERE role = 'employee' AND left_at IS NULL AND rentman_crew_id IS NOT NULL ORDER BY id").all();
      for (const u of users) {
        if (!store.visibleTo(u.id)) continue;
        for (const g of dueFor(u.id, nowMs)) {
          const projectId = String(g.projectId);
          if (sent.get(u.id, projectId, g.day)) continue;
          if (store.hasEventEntry(u.id, projectId, g.day) || store.isDismissed(u.id, projectId, g.day)) continue;
          let result;
          try {
            result = await send(u.id, 'Stunden eintragen', `Bitte trage deine Stunden für ${g.name} ein.`, '/stunden.html');
          } catch (err) {
            console.error('Stundenerfassung: Erinnerung nicht zugestellt', err.message);
            continue;
          }
          if (!delivered(result)) continue;
          remember.run(u.id, projectId, g.day);
          n += 1;
        }
      }
    } finally {
      running = false;
    }
    return n;
  }

  function start() {
    const tick = () => {
      try {
        run().catch(err => console.error('Stundenerfassung: Erinnerungen fehlgeschlagen', err.message));
      } catch (err) {
        console.error('Stundenerfassung: Erinnerungen fehlgeschlagen', err.message);
      }
    };
    setTimeout(tick, FIRST_RUN_MS).unref();
    setInterval(tick, INTERVAL_MS).unref();
  }

  return { run, start };
}

module.exports = { createReminders };
