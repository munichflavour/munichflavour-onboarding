// Steuert die Importläufe: nie zwei gleichzeitig (gemeinsam für Knopf und nächtlichen Lauf), Zustand im Speicher.
// In Tests sind get (app.locals.betriebRentmanGet) und die Pause zwischen Seiten (app.locals.betriebImportPause)
// austauschbar.
const rentman = require('../../catering/rentman');
const { runImport } = require('./run');

function createImporter({ db, app, teile }) {
  const zustand = { laeuft: false, stand: null, fehler: null };
  const get = (...args) => (app.locals.betriebRentmanGet || rentman.get)(...args);
  const bereit = () => rentman.isConfigured();
  function starten() {
    if (zustand.laeuft || !bereit()) return false;
    Object.assign(zustand, { laeuft: true, stand: null, fehler: null });
    const pause = app.locals.betriebImportPause === undefined ? 200 : app.locals.betriebImportPause;
    runImport({ db, get, teile, pause, onProgress: (p) => { zustand.stand = p; } })
      .then((r) => { zustand.fehler = r.fehler; })
      .catch(() => { zustand.fehler = 'Der Import ist fehlgeschlagen. Bitte später erneut versuchen.'; })
      .finally(() => { zustand.laeuft = false; zustand.stand = null; });
    return true;
  }
  return { zustand, starten, bereit, get };
}

module.exports = { createImporter };
