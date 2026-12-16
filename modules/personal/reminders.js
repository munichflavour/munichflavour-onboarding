// Erinnerungen der Personalakte per Push, je Person, Hinweis und Frist (dueKey) höchstens einmal (Tabelle personal_push).
// Mitarbeiter: Hygienebelehrung und Immatrikulation, nur mit Push-Abo (ohne Abo kommt die Meldung, sobald es eins gibt).
// Admins mit Freigabe „Personal“: Führerschein läuft ab, ist abgelaufen oder die Prüfung ist fällig.
// Gemerkt wird nur, was mindestens ein Gerät erreicht hat; sonst versucht es der nächste Lauf erneut.
const EMPLOYEE_CODES = { hygiene_fehlt: 'Hygienebelehrung', hygiene_bald: 'Hygienebelehrung', hygiene_faellig: 'Hygienebelehrung',
  immatrikulation_fehlt: 'Immatrikulationsbescheinigung', immatrikulation_bald: 'Immatrikulationsbescheinigung',
  immatrikulation_abgelaufen: 'Immatrikulationsbescheinigung' };
// Führerscheinprüfung nur, wenn sie fällig ist (nie geprüft steht nur in der Liste).
const forAdmins = h => h.code === 'fs_bald' || h.code === 'fs_abgelaufen' || (h.code === 'fs_pruefen' && h.level === 'open');
const INTERVAL_MS = 6 * 3600 * 1000;
const FIRST_RUN_MS = 60 * 1000;

// Gemerkt wird nur, was wirklich ankam (Ergebnis { gesendet, fehler } von sendPush; Fehler ergeben undefined).
const delivered = result => Boolean(result && result.gesendet > 0);

function createReminders(db, { store, today, send }) {
  const sent = db.prepare('SELECT 1 FROM personal_push WHERE user_id = ? AND code = ? AND due_key = ?');
  const remember = db.prepare('INSERT OR IGNORE INTO personal_push (user_id, code, due_key) VALUES (?, ?, ?)');
  const hasSub = db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1');
  let running = false;

  async function run() {
    if (running) return 0;
    running = true;
    let n = 0;
    try {
      const day = today();
      const users = db.prepare(`SELECT id, full_name name, is_new, left_at, created_at FROM users WHERE role = 'employee' AND left_at IS NULL`).all();
      for (const u of users) {
        for (const h of store.hints(u.id, day, u)) {
          if (sent.get(u.id, h.code, h.dueKey)) continue;
          let result;
          if (EMPLOYEE_CODES[h.code]) {
            if (!hasSub.get(u.id)) continue;
            result = await send({ user: u.id }, EMPLOYEE_CODES[h.code], h.meText, '/unterlagen.html');
          } else if (forAdmins(h)) {
            result = await send('admins', 'Führerschein', `${u.name}: ${h.text}`, `/personal.html#${u.id}`);
          } else continue;
          if (!delivered(result)) continue;
          remember.run(u.id, h.code, h.dueKey);
          n += 1;
        }
      }
    } finally {
      running = false;
    }
    return n;
  }

  function start() {
    const tick = () => run().catch(err => console.error('Personalakte: Erinnerungen fehlgeschlagen', err.message));
    setTimeout(tick, FIRST_RUN_MS).unref();
    setInterval(tick, INTERVAL_MS).unref();
  }

  return { run, start };
}

module.exports = { createReminders };
