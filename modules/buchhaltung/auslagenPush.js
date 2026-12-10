// Push-Mitteilung „Neue Auslage“ an die Admins: Lädt ein Mitarbeiter einen privat bezahlten Beleg hoch,
// soll der Inhaber es mitbekommen, um das Geld zurückzuüberweisen. Der Portal-Server fragt die Buchhaltung
// dazu regelmäßig im privaten Netz ab (BUCHHALTUNG_URL, BUCHHALTUNG_TOKEN, Benutzername portal-system).
// Die Buchhaltung meldet einen Beleg, sobald er gelesen ist (dann mit Betrag), spätestens nach 15 Minuten.
// Die zuletzt gemeldete Nummer steht in settings, damit nach einem Neustart nichts doppelt kommt.
const SEEN_KEY = 'buchhaltung_auslagen_seen';
const URL_LIST = '/buchhaltung/#auslagen';
const MAX_SINGLE = 3;                          // mehr auf einmal: eine Sammelmitteilung
const SYSTEM_USER = 'portal-system';

const euro = cents => `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;

function message(item) {
  if (Number.isInteger(item.amountCents)) {
    return `${item.person} hat ${euro(item.amountCents)} privat ausgelegt${item.supplier ? ` (${item.supplier})` : ''}. Bitte zurücküberweisen.`;
  }
  return `${item.person} hat einen privat bezahlten Beleg hochgeladen. Bitte zurücküberweisen.`;
}

function createAuslagenPoller({ db, url, token, send, fetchImpl = fetch, timeoutMs = 20000 }) {
  const getSeen = () => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SEEN_KEY);
    return row && /^\d+$/.test(row.value) ? Number(row.value) : null;
  };
  const setSeen = n => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(SEEN_KEY, String(n));
  let running = false;
  // Probleme mit der Buchhaltung nur beim Wechsel ins Log, sonst wüchse es alle 3 Minuten um eine Zeile.
  let problem = null;
  const report = text => {
    if (text === problem) return;
    if (text) console.error('Auslagen-Abfrage fehlgeschlagen:', text);
    else console.error('Auslagen-Abfrage klappt wieder.');
    problem = text;
  };
  // send liefert { gesendet, fehler }. Scheitert der Versand an allen Geräten, bleibt die Stelle für den nächsten Lauf.
  // Ohne Admin-Gerät (0 und 0) gilt die Auslage als gemeldet.
  let totals;
  const sendCounted = async (...args) => {
    const r = await send(...args);
    if (r && typeof r === 'object') { totals.gesendet += r.gesendet || 0; totals.fehler += r.fehler || 0; }
    else totals.gesendet++;
  };

  async function poll() {
    if (!url || !token || running) return;
    running = true;
    try {
      const seen = getSeen();
      const ziel = `${url.replace(/\/$/, '')}/internal/auslagen-neu${seen === null ? '' : `?after=${seen}`}`;
      const res = await fetchImpl(ziel, {
        headers: { 'x-buchhaltung-token': token, 'x-buchhaltung-user': SYSTEM_USER, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return report(`Status ${res.status}`);
      const data = await res.json().catch(() => null);
      if (!data || !Number.isInteger(data.next) || !Array.isArray(data.items)) return report('unerwartete Antwort');
      report(null);
      const items = data.items.filter(i => i && typeof i.person === 'string');
      if (seen === null || !items.length) return setSeen(data.next);   // erster Lauf: nur die Stelle merken, Altes nicht melden
      totals = { gesendet: 0, fehler: 0 };
      if (items.length > MAX_SINGLE) {
        await sendCounted('Neue Auslagen', `${items.length} neue privat bezahlte Belege. Bitte zurücküberweisen.`, URL_LIST);
      } else {
        for (const item of items) await sendCounted('Neue Auslage', message(item), URL_LIST);
      }
      if (totals.gesendet === 0 && totals.fehler > 0) return;
      setSeen(data.next);
    } catch (err) {
      report(err.message);
    } finally {
      running = false;
    }
  }
  return { poll };
}

module.exports = { createAuslagenPoller, SEEN_KEY };
