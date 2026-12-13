// Schreiben einer importierten Liste in eine Stammtabelle (Phase 1 der Rentman-Ablösung).
// Nur Datensätze mit herkunft = 'rentman' werden angefasst; Testdaten (herkunft = 'app') nie.
// Neu: einfügen. Gleicher Prüfwert: nichts ändern. Anderer Prüfwert: übernehmen, geaendert_am setzen.
// Nicht mehr geliefert: verschwunden_am setzen (nicht löschen). Wieder geliefert: verschwunden_am zurücksetzen.
const { pruefwert } = require('./map');
const { ImportError, LEER } = require('./fetch');

const leereZahlen = rentman => ({ rentman, neu: 0, geaendert: 0, unveraendert: 0, verschwunden: 0, wieder: 0, geloescht: 0, nicht_uebernommen: {} });

// Liefert Rentman für eine Liste nichts, obwohl die App Datensätze daraus hat, ist das eine Störung:
// lieber abbrechen, als alles als verschwunden zu markieren oder zu löschen.
function pruefeNichtLeer(db, tabelle, anzahl) {
  if (anzahl > 0) return;
  const da = db.prepare(`SELECT 1 FROM ${tabelle} WHERE herkunft = 'rentman' AND verschwunden_am IS NULL LIMIT 1`).get();
  if (da) throw new ImportError(LEER);
}

// zeilen: Objekte mit rentman_id und den Spalten der Tabelle. nurPruefwert: Schlüssel, die nur in den Prüfwert
// eingehen und nicht als Spalte geschrieben werden (zum Beispiel Verweise, die erst danach aufgelöst werden).
// rentman: Anzahl in Rentman (Standard: Anzahl der Zeilen). Gibt { ids: Map rentman_id -> id, zahlen } zurück.
function schreibeListe(db, tabelle, zeilen, { jetzt, nurPruefwert = [], rentman = zeilen.length }) {
  const zahlen = leereZahlen(rentman);
  const vorhanden = new Map(db.prepare(`SELECT id, rentman_id, pruefwert, verschwunden_am FROM ${tabelle} WHERE herkunft = 'rentman'`)
    .all().map(r => [r.rentman_id, r]));
  const ids = new Map();
  const statements = new Map();
  const stmt = (sql) => { if (!statements.has(sql)) statements.set(sql, db.prepare(sql)); return statements.get(sql); };
  for (const row of zeilen) {
    const pw = pruefwert(row);
    const spalten = Object.keys(row).filter(k => k !== 'rentman_id' && !nurPruefwert.includes(k));
    const werte = spalten.map(k => row[k]);
    const alt = vorhanden.get(row.rentman_id);
    if (!alt) {
      const r = stmt(`INSERT INTO ${tabelle} (rentman_id, herkunft, pruefwert, importiert_am, geaendert_am, ${spalten.join(', ')})
        VALUES (?, 'rentman', ?, ?, ?, ${spalten.map(() => '?').join(', ')})`).run(row.rentman_id, pw, jetzt, jetzt, ...werte);
      ids.set(row.rentman_id, Number(r.lastInsertRowid));
      zahlen.neu += 1;
      continue;
    }
    ids.set(row.rentman_id, alt.id);
    vorhanden.delete(row.rentman_id);
    if (alt.pruefwert !== pw) {
      stmt(`UPDATE ${tabelle} SET ${spalten.map(k => `${k} = ?`).join(', ')}, pruefwert = ?, importiert_am = ?, geaendert_am = ?, verschwunden_am = NULL WHERE id = ?`)
        .run(...werte, pw, jetzt, jetzt, alt.id);
      zahlen.geaendert += 1;
    } else {
      if (alt.verschwunden_am) stmt(`UPDATE ${tabelle} SET verschwunden_am = NULL WHERE id = ?`).run(alt.id);
      zahlen.unveraendert += 1;
    }
    if (alt.verschwunden_am) zahlen.wieder += 1;
  }
  for (const alt of vorhanden.values()) {
    if (alt.verschwunden_am) continue;
    stmt(`UPDATE ${tabelle} SET verschwunden_am = ? WHERE id = ?`).run(jetzt, alt.id);
    zahlen.verschwunden += 1;
  }
  return { ids, zahlen };
}

const zaehleNicht = (zahlen, grund, n = 1) => { zahlen.nicht_uebernommen[grund] = (zahlen.nicht_uebernommen[grund] || 0) + n; };

module.exports = { schreibeListe, pruefeNichtLeer, leereZahlen, zaehleNicht };
