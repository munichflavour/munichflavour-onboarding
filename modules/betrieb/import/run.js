// Ein Importlauf (Phase 1 der Rentman-Ablösung): erst alle Teile aus Rentman holen, dann alles in einer
// Transaktion schreiben. Bricht etwas ab, bleibt der alte Stand vollständig erhalten. Jeder Lauf steht im Protokoll
// bt_import_laeufe, auch ein fehlgeschlagener (nur Anzahlen und eigene Fehlertexte, keine Namen).
const { ImportError } = require('./fetch');

const UNBEKANNT = 'Der Import ist fehlgeschlagen. Bitte später erneut versuchen.';

// voll: alles vollständig lesen, auch unverändertes Material vergangener Projekte (Teil projekte).
async function runImport({ db, get, teile, jetzt = () => new Date(), pause = 200, onProgress = () => {}, voll = false }) {
  const start = jetzt();
  const id = Number(db.prepare("INSERT INTO bt_import_laeufe (begonnen_am, ergebnis) VALUES (?, 'laeuft')").run(start.toISOString()).lastInsertRowid);
  const ende = (ergebnis, fehler, zahlen) => db.prepare('UPDATE bt_import_laeufe SET beendet_am = ?, ergebnis = ?, fehler = ?, zahlen = ? WHERE id = ?')
    .run(jetzt().toISOString(), ergebnis, fehler, zahlen ? JSON.stringify(zahlen) : null, id);
  try {
    const daten = [];
    for (const teil of teile) daten.push(await teil.holen(get, { pause, onProgress, db, jetzt: start, voll }));
    const zahlen = {};
    db.transaction(() => {
      teile.forEach((teil, i) => Object.assign(zahlen, teil.schreiben(db, daten[i], { jetzt: start })));
    })();
    ende('ok', null, zahlen);
    return { id, ergebnis: 'ok', zahlen, fehler: null };
  } catch (err) {
    const known = err instanceof ImportError;
    const fehler = known ? err.message : UNBEKANNT;
    // Nur eigene Texte ins Log; bei einem Fehler im eigenen Code der Stapel (enthält keine Rentman-Antworten).
    console.error('Import fehlgeschlagen:', known ? err.message : (err && err.stack) || 'unbekannter Fehler');
    ende('fehler', fehler, null);
    return { id, ergebnis: 'fehler', zahlen: null, fehler };
  }
}

module.exports = { runImport, UNBEKANNT };
