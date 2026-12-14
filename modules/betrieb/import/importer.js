// Steuert die Importläufe: nie zwei gleichzeitig (gemeinsam für Knopf und nächtlichen Lauf), Zustand im Speicher.
// In Tests sind get (app.locals.betriebRentmanGet) und die Pause zwischen Seiten (app.locals.betriebImportPause)
// austauschbar.
const rentman = require('../../catering/rentman');
const { runImport } = require('./run');
const { istFaellig, istVollerLauf } = require('./nachts');

const ALLE_10_MINUTEN = 10 * 60 * 1000;

function createImporter({ db, app, teile }) {
  const zustand = { laeuft: false, stand: null, fehler: null };
  const get = (...args) => (app.locals.betriebRentmanGet || rentman.get)(...args);
  const bereit = () => rentman.isConfigured();
  // voll: auch unverändertes Material vergangener Projekte lesen.
  function starten({ voll = false } = {}) {
    if (zustand.laeuft || !bereit()) return false;
    Object.assign(zustand, { laeuft: true, stand: null, fehler: null });
    const pause = app.locals.betriebImportPause === undefined ? 200 : app.locals.betriebImportPause;
    runImport({ db, get, teile, pause, voll, onProgress: (p) => { zustand.stand = p; } })
      .then((r) => { zustand.fehler = r.fehler; })
      .catch(() => { zustand.fehler = 'Der Import ist fehlgeschlagen. Bitte später erneut versuchen.'; })
      .finally(() => { zustand.laeuft = false; zustand.stand = null; });
    return true;
  }
  // Nächtlicher Lauf: prüft alle 10 Minuten, ob er fällig ist. Ein fehlgeschlagener Lauf wird in derselben Nacht
  // beim nächsten Prüfen wiederholt, weil nur erfolgreiche Läufe zählen.
  let timer = null;
  function nachtsPruefen(jetzt = new Date()) {
    const letzter = db.prepare("SELECT begonnen_am FROM bt_import_laeufe WHERE ergebnis = 'ok' ORDER BY id DESC LIMIT 1").get();
    return istFaellig(letzter ? letzter.begonnen_am : null, jetzt) ? starten({ voll: istVollerLauf(jetzt) }) : false;
  }
  // Ein Fehler beim Prüfen darf den Server nie mitreißen (läuft in einem Timer): eigener Text ins Log, sonst nichts.
  function nachtsTick(jetzt = new Date()) {
    try { return nachtsPruefen(jetzt); } catch {
      console.error('Nächtlicher Import: Prüfen fehlgeschlagen.');
      return false;
    }
  }
  function nachts() {
    if (!timer) {
      timer = setInterval(() => nachtsTick(), ALLE_10_MINUTEN);
      timer.unref();
    }
    return timer;
  }
  return { zustand, starten, bereit, get, nachts, nachtsPruefen, nachtsTick };
}

module.exports = { createImporter };
