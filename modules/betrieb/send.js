// Einziger Weg, auf dem die neuen Bereiche Nachrichten verschicken. Im Schattenbetrieb bekommen nur Konten mit Zugang
// etwas (Entwickler-Admin, Testkonto): kein echter Mitarbeiter erfährt vor dem Stichtag von den neuen Bereichen.
// Zugang und Modus werden bei jedem Versand neu gelesen, ein entzogener Zugang gilt also sofort.
const { getModus, hasAccess } = require('./access');

function createSender({ db, sendPushToUser }) {
  const exists = id => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id);

  // userIds: Konten, die die Nachricht bekommen sollen. Ergebnis: { gesendet, fehler, gesperrt }
  // (gesendet/fehler zählen Geräte, gesperrt die Konten, die im Schattenbetrieb nichts bekommen).
  async function send(userIds, title, body, url) {
    const ids = [...new Set((userIds || []).filter(id => Number.isInteger(id)))];
    const live = getModus(db) === 'live';
    const allowed = ids.filter(id => (live ? exists(id) : hasAccess(db, id)));
    const results = await Promise.allSettled(allowed.map(id => Promise.resolve().then(() => sendPushToUser(id, title, body, url))));
    const out = { gesendet: 0, fehler: 0, gesperrt: ids.length - allowed.length };
    for (const r of results) {
      if (r.status === 'fulfilled') {
        out.gesendet += (r.value && r.value.gesendet) || 0;
        out.fehler += (r.value && r.value.fehler) || 0;
      } else out.fehler += 1;
    }
    return out;
  }
  return { send };
}

module.exports = { createSender };
