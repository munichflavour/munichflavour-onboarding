// Push-Mitteilung „Postfach-Abruf gestört“ an die Admins: Holt die Buchhaltung seit Stunden keine Rechnungsmails
// mehr ab, soll der Inhaber es mitbekommen. Das Portal fragt dazu die Buchhaltung regelmäßig im privaten Netz ab
// (BUCHHALTUNG_URL, BUCHHALTUNG_TOKEN, Benutzername portal-system). Gemeldet wird einmal je Beginn der Störung;
// der Beginn steht in settings, damit nach einem Neustart nichts doppelt kommt. Der Grund aus der Buchhaltung
// (kann Fehlertext von Microsoft enthalten) steht weder in der Mitteilung noch im Log.
const SEEN_KEY = 'buchhaltung_postfach_gemeldet';
const URL_POSTFACH = '/buchhaltung/#postfach';
const SYSTEM_USER = 'portal-system';
const TITLE = 'Postfach-Abruf gestört';
const BODY = 'Rechnungsmails kommen gerade nicht in der Buchhaltung an. Bitte nachsehen.';

function createPostfachPoller({ db, url, token, send, fetchImpl = fetch, timeoutMs = 20000 }) {
  const getSeen = () => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SEEN_KEY);
    return row ? row.value : null;
  };
  const setSeen = v => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(SEEN_KEY, v);
  let running = false;
  // Probleme mit der Buchhaltung nur beim Wechsel ins Log, sonst wüchse es alle 5 Minuten um eine Zeile.
  let problem = null;
  const report = text => {
    if (text === problem) return;
    if (text) console.error('Postfach-Abfrage fehlgeschlagen:', text);
    else console.error('Postfach-Abfrage klappt wieder.');
    problem = text;
  };

  async function poll() {
    if (!url || !token || running) return;
    running = true;
    try {
      const res = await fetchImpl(`${url.replace(/\/$/, '')}/internal/postfach`, {
        headers: { 'x-buchhaltung-token': token, 'x-buchhaltung-user': SYSTEM_USER, accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return report(`Status ${res.status}`);
      const data = await res.json().catch(() => null);
      if (!data || typeof data.gestoert !== 'boolean') return report('unerwartete Antwort');
      report(null);
      if (!data.gestoert || typeof data.brokenSince !== 'string' || !data.brokenSince) return;
      if (getSeen() === data.brokenSince) return;
      // send liefert { gesendet, fehler }. Scheitert der Versand an allen Geräten, bleibt es für den nächsten Lauf.
      // Ohne Admin-Gerät (0 und 0) gilt die Störung als gemeldet.
      const r = await send(TITLE, BODY, URL_POSTFACH);
      if (r && typeof r === 'object' && !(r.gesendet > 0) && r.fehler > 0) return;
      setSeen(data.brokenSince);
    } catch (err) {
      report(err.message);
    } finally {
      running = false;
    }
  }
  return { poll };
}

module.exports = { createPostfachPoller };
