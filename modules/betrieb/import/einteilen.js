// Einteilung der Rentman-Kontakte in Kunden und Orte und die 3-Jahres-Regel (Phase 1 der Rentman-Ablösung).
// Ein Projekt zählt mit seinem Ende (planperiod_end); fehlt es oder liegt vor der Anlage (alte Platzhalter wie 1979),
// zählt die Anlage. Aktuell ist ein Projekt, das am Stichtag (heute vor 3 Kalenderjahren) oder später liegt. Jeder Status zählt.
const { idOf } = require('./map');

const GRUND_PRIVAT = 'privat, ohne Projekt in 3 Jahren';

function grenzeVon(jetzt) {
  const g = new Date(jetzt.getTime());
  g.setUTCFullYear(g.getUTCFullYear() - 3);
  return g;
}

function projektDatum(p) {
  const ende = Date.parse(p.planperiod_end);
  const anlage = Date.parse(p.created);
  if (Number.isNaN(ende)) return Number.isNaN(anlage) ? null : anlage;
  if (!Number.isNaN(anlage) && ende < anlage) return anlage;
  return ende;
}

// kontakte: Rentman-Zeilen (/contacts), projekte: Rentman-Zeilen (/projects).
// Gibt Map rentman_id -> { uebernehmen, istKunde, istOrt, mitPersonen, grund } zurück.
// Kontakte (Rentman-IDs), die Kunde oder Ort eines aktuellen Projekts sind, dazu alle Kunden und Orte überhaupt.
function projektRollen(projekte, jetzt) {
  const grenze = grenzeVon(jetzt).getTime();
  const kunde = new Set();
  const ort = new Set();
  const aktuell = new Set();
  for (const p of projekte) {
    const datum = projektDatum(p);
    const neu = datum !== null && datum >= grenze;
    for (const [feld, set] of [['customer', kunde], ['location', ort]]) {
      const rid = idOf(p[feld]);
      if (!rid) continue;
      set.add(rid);
      if (neu) aktuell.add(rid);
    }
  }
  return { kunde, ort, aktuell };
}

function einteilen(kontakte, projekte, { jetzt, ortsOrdnerId }) {
  const { kunde, ort, aktuell } = projektRollen(projekte, jetzt);
  const ergebnis = new Map();
  for (const k of kontakte) {
    const rid = Number(k.id);
    let istKunde = kunde.has(rid);
    let istOrt = ort.has(rid);
    if (!istKunde && !istOrt) {
      if (idOf(k.folder) === ortsOrdnerId) istOrt = true;
      else istKunde = true;
    }
    const istAktuell = aktuell.has(rid);
    const uebernehmen = k.type === 'company' || istAktuell;
    ergebnis.set(rid, { uebernehmen, istKunde, istOrt, mitPersonen: istAktuell, grund: uebernehmen ? null : GRUND_PRIVAT });
  }
  return ergebnis;
}

module.exports = { einteilen, projektRollen, grenzeVon, projektDatum, GRUND_PRIVAT };
