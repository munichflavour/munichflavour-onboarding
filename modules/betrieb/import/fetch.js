// Lesen aus Rentman für den Import (Phase 1 der Rentman-Ablösung). Nur GET über das übergebene get
// (rentman.get oder in Tests ein Ersatz), seitenweise, mit kurzen Pausen.
// Fehler werden zu ImportError mit festen eigenen Texten: nie Adresse, Schlüssel oder Antworttext von Rentman.
const PAGE = 300;
const ABGELEHNT = 'Rentman hat den Zugang abgelehnt.';
const AUSFALL = 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.';
const LEER = 'Rentman hat keine Liste geliefert. Bitte später erneut versuchen.';

class ImportError extends Error {}

function toImportError(err) {
  if (err instanceof ImportError) return err;
  const status = err && err.status;
  return new ImportError(status === 401 || status === 403 ? ABGELEHNT : AUSFALL);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Alle Zeilen einer Liste. fields: Komma-Liste der benötigten Felder (Datensparsamkeit, kleinere Antworten);
// null liest alle Felder (für Listen, in denen ein Feld nicht sicher benannt ist).
async function fetchAll(get, path, fields, { pause = 200 } = {}) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    if (offset && pause) await sleep(pause);
    let body;
    const params = fields === null ? { limit: PAGE, offset } : { fields, limit: PAGE, offset };
    try { body = await get(path, params); } catch (err) { throw toImportError(err); }
    const data = body && body.data;
    if (!Array.isArray(data)) throw new ImportError(LEER);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

module.exports = { fetchAll, ImportError, toImportError, ABGELEHNT, AUSFALL, LEER, PAGE };
