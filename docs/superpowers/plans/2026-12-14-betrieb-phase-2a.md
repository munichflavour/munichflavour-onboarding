# Rentman-Ablösung Phase 2a (Projekte und Material) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Projekte mit Zeitplan und Material aus Rentman in den versteckten Bereich „Projekte (Test)“ einlesen, Testprojekte erlauben, die Anzahl im Lager pflegen und Überbuchungen von Mietmaterial erkennen.

**Architecture:** Neuer Import-Teil `projekte` im bestehenden `runImport` (nach `lager` und `kontakte`), der Kopf, Status, Projektarten und das Material je Projekt liest und in derselben Transaktion schreibt. Fachlogik in `modules/betrieb/projekte.js` (Liste, Detail, Testprojekte) und `modules/betrieb/belegung.js` (Anzahl, Belegung, Überbuchung); Routen in `modules/betrieb/routes/projekte.js` am versteckten Router; Seiten unter `modules/betrieb/web/`.

**Tech Stack:** Node/Express, better-sqlite3 (`foreign_keys` aus), node:test, Playwright, Vanilla-JS.

**Spec:** `docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md` (Gesamtkonzept `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md`, Phase 1 `docs/superpowers/specs/2026-12-13-betrieb-phase-1-design.md`).

## Global Constraints

- Keine Gedankenstriche (em-dash U+2014, en-dash U+2013) in Texten, Oberflächen, Commits, Kommentaren und Pull Requests. Prüfen mit `LC_ALL=C.UTF-8 grep -rnP "\x{2014}|\x{2013}" <Dateien>` (erwartet: keine Ausgabe).
- Alle Seiten und Routen hängen am versteckten Router aus `modules/betrieb/index.js` (für alle außer dem Entwickler-Admin dieselbe 404 wie für eine unbekannte Adresse, `Cache-Control: no-store`). In `public/` darf weder Name noch Adresse des Bereichs stehen.
- Nur GET an Rentman. Der Schlüssel `RENTMAN_API` erscheint nie in Antworten, Protokollen oder im Browser; Fehler werden zu `ImportError` mit den festen Texten aus `import/fetch.js`.
- Erst alles holen, dann in **einer** Transaktion schreiben; ein Fehler mitten im Lesen eines Projektmaterials bricht den ganzen Lauf ab, der alte Stand bleibt.
- Nur Zeilen mit `herkunft = 'rentman'` fasst der Import an; Testdaten (`herkunft = 'app'`, `test = 1`) nie. Importierte Datensätze sind über die API schreibgeschützt (409 „Importierte Daten sind schreibgeschützt.“).
- Fremdschlüssel sind aus: abhängige Zeilen (Gruppen, Positionen, Kinder) löscht der Code selbst.
- Tabellenänderungen nur als neuer Eintrag `MIGRATIONS[2]` in `modules/betrieb/schema.js`, bestehende Einträge nie ändern.
- Belegende Status: `Bestätigt`, `Gepackt`, `Am Veranstaltungsort`, `Retour`. Vorgemerkt: `Option` und optionale Positionen. Alle anderen Status belegen nichts.
- Belegt wird auf die genaue Uhrzeit vom Beginn des Aufbaus (`plan_von`) bis zum Ende des Abbaus (`plan_bis`); eine Position mit eigenem Zeitraum nutzt ihren. Endet A, wenn B beginnt, überschneiden sie sich nicht.
- Testprojekte zählen nie in der Übersicht der echten Überbuchungen; in der Ansicht eines Testprojekts zählt es zusätzlich, eine Kopie ersetzt dabei ihr Original.
- Tests nur mit erfundenen Personen und Firmen. Keine echten Namen oder Telefonnummern in Code, Tests oder Doku.
- Änderungen nur unter `modules/betrieb/web/` brauchen keine neue `STATIC_CACHE`-Version; dieser Plan ändert nichts in `public/` und nichts an der Mitarbeiteransicht (keine neue Anleitung, keine PDF).
- Oberflächen: Design „Bar-Karte“, Farben nur über Variablen aus `public/css/style.css`, Statusschilder `.st-chip` mit Symbol und Text (nie Farbe allein), geprüft bei 390 px und 1280 px, Hell und Dunkel.
- Volle Testreihe: `timeout 590 npm test > /tmp/claude-0/s/509297034888/scratchpad/portal-test.log 2>&1; grep -E "^# (tests|pass|fail|skipped)" /tmp/claude-0/s/509297034888/scratchpad/portal-test.log` (erwartet: `fail 0`, ein bekannter `skipped`).
- Commits mit zweitem `-m`: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` und `Claude-Session: https://claude.ai/code/session_01MNUTDzwRLySdNjzFsr3ff8`. Branch `betrieb-phase-2a-entwurf`. Nichts nach `main` ohne Rückfrage.

## Review Focus

1. **Grenze der Belegung:** Event A belegt bis 15:00, Event B ab 15:00 (und eine Position mit eigenem Zeitraum über Mitternacht). Erwartet: keine Überschneidung bei A/B, die Mitternachts-Position zählt in beiden Tagen. Test in Task 5 („Ende gleich Beginn überschneidet nicht“).
2. **Halb gelesenes Material:** Die zweite Seite des Materials eines Projekts schlägt fehl, nachdem andere Projekte schon gelesen wurden. Erwartet: Lauf `fehler`, das alte Material aller Projekte unverändert. Test in Task 2 („Fehler mitten im Material behält den alten Stand“).
3. **Original fällt weg:** Ein importiertes Projekt fällt aus dem 3-Jahres-Zeitraum, eine Testkopie davon (`kopie_von`) besteht. Erwartet: Die Kopie bleibt bestehen und lässt sich öffnen, ändern und berechnen; `kopie_von` zeigt ins Leere ohne Fehler. Test in Task 4 („Kopie überlebt das Löschen des Originals“).
4. **Verwaiste Set-Inhalte:** Rentman liefert eine Position mit `parent` auf eine Position, die nicht in der Liste ist. Erwartet: Sie wird als Position oberster Ebene gespeichert und zählt im Protokoll unter `nicht_uebernommen` nicht als verloren. Test in Task 2 („Kind ohne Eltern bleibt oben stehen“).
5. **Art umgestellt nach Anzahl:** Ein Mietartikel mit Anzahl 2 wird auf Verbrauch gestellt. Erwartet: keine Überbuchung, nicht in „Ohne Anzahl“, Anzahl bleibt gespeichert und gilt wieder, sobald er zurück auf Mietmaterial steht. Test in Task 5 („Anzahl ruht bei Verbrauch“).

---

## Dateien

| Datei | Aufgabe |
|---|---|
| `modules/betrieb/schema.js` | `MIGRATIONS[2]`: neue Tabellen, `bt_art_regeln` mit `miete` |
| `modules/betrieb/import/fetch.js` | `fetchAll` ohne `fields`, wenn `fields` null ist |
| `modules/betrieb/import/map.js` | `mapStatus`, `mapProjektart`, `mapProjekt`, `mapGruppe`, `mapMaterial` |
| `modules/betrieb/import/projekte.js` | neuer Import-Teil `projekte` |
| `modules/betrieb/import/run.js` | `holen` bekommt `db`, `jetzt`, `voll` |
| `modules/betrieb/import/nachts.js`, `importer.js` | voller Lauf in der Nacht auf Sonntag, `starten({ voll })` |
| `modules/betrieb/projekte.js` | Liste, Detail, Zeitplan, Testprojekte, Kopie, Material bearbeiten |
| `modules/betrieb/belegung.js` | Anzahl im Lager, Belegung, Überbuchungen, „Ohne Anzahl“ |
| `modules/betrieb/lager.js` | Art je Artikel auch Mietmaterial, Anzahl im Detail, Löschen räumt Positionen auf |
| `modules/betrieb/abgleich.js` | Projekte im Abgleich, „Auffällig“, Stichprobe Projekte, Testprotokoll 2a |
| `modules/betrieb/routes/projekte.js` (neu), `routes/lager.js`, `routes/import.js`, `routes/abgleich.js` | Routen |
| `modules/betrieb/index.js` | Teil `projekte` registrieren, Routen einhängen |
| `modules/betrieb/web/projekte.html`, `projekte.js`, `projekt.html`, `projekt.js`, `ueberbuchungen.html`, `ueberbuchungen.js` (neu); `index.html`, `lager.html`, `lager.js`, `abgleich.html`, `abgleich.js`, `betrieb.css` | Oberfläche |
| `test/betrieb-fake-rentman.js` | `projekteDaten()` |
| `test/betrieb-import-projekte.test.js`, `test/betrieb-belegung.test.js`, `test/betrieb-projekte-api.test.js`, `test/betrieb-projekte-ui.test.js` (neu); `test/betrieb-lager-api.test.js`, `test/betrieb-abgleich.test.js`, `test/betrieb-import-api.test.js` | Tests |
| `CLAUDE.md`, `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md` | Doku |

## Feldzuordnung Rentman zu App (Entscheidungen des Bauenden, Spec 11)

Grundlage ist der Bericht der Bestandsaufnahme vom 13.12.2026. Der erste versteckte Lauf mit Abgleich und Stichprobe zeigt, ob es stimmt.

- `/projects` wird **ohne** `fields` gelesen (alle Felder), weil die Bemerkung in der Liste nicht auftaucht und ein unbekannter Feldname in `fields` die ganze Liste kosten könnte. Projekt: `number` → `nummer`, `name`, `project_type` → `projektart_id`, `customer` → `kunde_id`, `cust_contact` → `kunde_ap_id`, `location` → `ort_id`, `loc_contact` → `ort_ap_id`, `account_manager` → `projektleitung` (Name aus `/crew` `displayname`, nur Text), `tags` → `schlagworte` (Text, Liste mit „, “ verbunden), `planperiod_start/end` → `plan_von/plan_bis`, `usageperiod_start/end` → `nutzung_von/nutzung_bis`, `created` → `angelegt_am`, `modified` → `rentman_geaendert`, `remark` → `hinweise` (fehlt das Feld, bleibt es leer; der Abgleich zeigt „Hinweise gefüllt: n von m“, bei 0 ist das Feld zu klären).
- Status: `/subprojects` (`id,project,status,order`), je Projekt das erste nach `order`, dann `id`; die Zahl der Unterprojekte geht nach `unterprojekte`.
- `/statuses` (`id,name`) → `bt_status`; `/projecttypes` (`id,name`) → `bt_projektarten`; `/crew` (`id,displayname`) nur für den Namen der Projektleitung.
- Gruppen `/projects/{id}/projectequipmentgroup` (`id,name,order,remark`). Positionen `/projects/{id}/projectequipment` (`id,equipment,parent,quantity,quantity_total,equipment_group,discount,is_option,factor,order,unit_price,name,external_remark,internal_remark,planperiod_start,planperiod_end`). `quantity` → `menge`, `quantity_total` → `menge_gesamt`; Anzeige und Belegung nehmen `menge_gesamt`, wenn gesetzt, sonst `menge` (Funktion `mengeVon(pos)`). Eigener Zeitraum nur, wenn er vom Planungszeitraum des Projekts abweicht, sonst beide Felder null.

## Tabellen (`MIGRATIONS[2]`)

Gemeinsame Spalten wie Phase 1: `id INTEGER PRIMARY KEY, rentman_id INTEGER UNIQUE, herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman','app')), test INTEGER NOT NULL DEFAULT 0, verschwunden_am TEXT, pruefwert TEXT, importiert_am TEXT, geaendert_am TEXT` (im Folgenden „Stammspalten“).

- `bt_status` (Stammspalten, `name TEXT NOT NULL`)
- `bt_projektarten` (Stammspalten, `name TEXT NOT NULL`)
- `bt_anzahl` (`artikel_id INTEGER PRIMARY KEY`, `anzahl INTEGER NOT NULL CHECK (anzahl >= 0)`, `geaendert_am TEXT NOT NULL`)
- `bt_projekte` (Stammspalten, `nummer TEXT`, `name TEXT NOT NULL`, `status_id INTEGER`, `projektart_id INTEGER`, `kunde_id INTEGER`, `kunde_ap_id INTEGER`, `ort_id INTEGER`, `ort_ap_id INTEGER`, `projektleitung TEXT`, `schlagworte TEXT`, `plan_von TEXT`, `plan_bis TEXT`, `nutzung_von TEXT`, `nutzung_bis TEXT`, `angelegt_am TEXT`, `rentman_geaendert TEXT`, `hinweise TEXT`, `gaeste INTEGER`, `anlass TEXT`, `unterprojekte INTEGER`, `fehlende_verweise TEXT`, `material_gelesen_am TEXT`, `kopie_von INTEGER`, `suchtext TEXT`), Index auf `plan_bis`.
- `bt_projekt_gruppen` (`id INTEGER PRIMARY KEY`, `rentman_id INTEGER`, `projekt_id INTEGER NOT NULL`, `name TEXT NOT NULL`, `rang INTEGER`, `bemerkung TEXT`), Index auf `projekt_id`.
- `bt_projekt_material` (`id INTEGER PRIMARY KEY`, `rentman_id INTEGER`, `projekt_id INTEGER NOT NULL`, `gruppe_id INTEGER`, `eltern_id INTEGER`, `artikel_id INTEGER`, `name TEXT NOT NULL`, `menge REAL NOT NULL`, `menge_gesamt REAL`, `rang INTEGER`, `optional INTEGER NOT NULL DEFAULT 0`, `bemerkung TEXT`, `interne_bemerkung TEXT`, `zeit_von TEXT`, `zeit_bis TEXT`, `preis_cent INTEGER`, `rabatt REAL`, `faktor REAL`), Indizes auf `projekt_id` und `artikel_id`.
- `bt_art_regeln` neu bauen (neue Tabelle `bt_art_regeln_neu` mit `CHECK (art IN ('miete','verbrauch','leistung'))`, Daten kopieren, alte löschen, umbenennen).

Gruppen und Positionen tragen keine Stammspalten: Sie gehören zum Projekt und werden beim Lesen eines Projekts vollständig ersetzt (wie `bt_set_inhalt` in Phase 1; ihre `id` ändert sich dabei, nie von außen darauf verweisen).

---

### Task 1: Tabellen, Import von Status, Projektarten und Projektköpfen

**Files:**
- Modify: `modules/betrieb/schema.js`, `modules/betrieb/import/fetch.js`, `modules/betrieb/import/map.js`, `modules/betrieb/import/run.js`, `modules/betrieb/index.js`
- Create: `modules/betrieb/import/projekte.js`
- Modify: `test/betrieb-fake-rentman.js`
- Create: `test/betrieb-import-projekte.test.js`

**Interfaces:**
- Consumes: `fetchAll`, `ImportError`, `LEER` (`import/fetch.js`); `schreibeListe`, `pruefeNichtLeer`, `zaehleNicht`, `leereZahlen` (`import/schreiben.js`); `projektDatum`, `grenzeVon` (`import/einteilen.js`); `idOf`, `text`, `normSuche` (`import/map.js`).
- Produces:
  - `fetchAll(get, path, fields, opts)`: bei `fields === null` ohne Schlüssel `fields` in den Parametern.
  - `runImport({ db, get, teile, jetzt, pause, onProgress, voll = false })` ruft `teil.holen(get, { pause, onProgress, db, jetzt: start, voll })`.
  - `map.js`: `mapStatus(row) -> { rentman_id, name }`, `mapProjektart(row) -> { rentman_id, name }`, `mapProjekt(row) -> { rentman_id, nummer, name, projektart_rid, kunde_rid, kunde_ap_rid, ort_rid, ort_ap_rid, leitung_rid, schlagworte, plan_von, plan_bis, nutzung_von, nutzung_bis, angelegt_am, rentman_geaendert, hinweise }`.
  - `import/projekte.js`: `projekte = { name: 'projekte', holen, schreiben }`, `FELDER`, `GRUND_ALT = 'älter als 3 Jahre'`. `schreiben` gibt `{ status, projektarten, projekte }` (je Zahlen wie `leereZahlen`) zurück; Material folgt in Task 2.
  - `bt_projekte.suchtext = normSuche(nummer, name, Kundenname, Ortsname, PLZ, Ort)`.

- [ ] **Step 1: Erfundene Projektdaten** in `test/betrieb-fake-rentman.js`: `projekteDaten()` liefert `/statuses` (alle 11 Namen aus der Spec, ids 1 bis 11, `Bestätigt` = 6, `Option` = 10, `Anfrage` = 3), `/projecttypes` (id 1 „Cocktailbar“, id 2 „Kaffeebar“), `/crew` (id 70 „Pia Planer“), `/subprojects` und `/projects` mit diesen Fällen, Stand 13.12.2026 (Grenze 13.12.2023), Kunden/Orte aus `kontakteDaten()`:
  - 1 „Sommerfest Beispiel GmbH“, Kunde 200 mit Ansprechpartner 300, Ort 205, Status Bestätigt, Planung 01.06.2026 14:00 bis 02.06.2026 02:00, Nutzung 01.06.2026 18:00 bis 01.06.2026 23:00, `remark` „ca. 120 Gäste, Firmenfeier“, `tags` „Sommer“.
  - 2 vergangen innerhalb des Zeitraums (Ende 01.03.2026), Option.
  - 3 außerhalb (Ende 30.11.2023).
  - 4 mit zwei Unterprojekten (Status nach `order`: zuerst Anfrage mit `order` 1, dann Bestätigt mit `order` 2), Ende 15.09.2025.
  - 5 mit Kunde 999 (nicht in der App), Ende 20.10.2025.
  - 6 Zukunft (Juli 2027), Planung gleich Nutzung (kein Aufbau, kein Abbau).
  Alle Projekte in `/projects` tragen zusätzlich `created`, `modified`, `number`, `project_type`, `account_manager` (`/crew/70`).

- [ ] **Step 2: Failing tests** in `test/betrieb-import-projekte.test.js` (Aufbau wie `test/betrieb-import-lager.test.js`: `:memory:`-DB, `migrate`, Teile `[lager, kontakte, projekte]`, `jetzt = () => new Date('2026-12-13T03:00:00Z')`, `pause: 0`):

```js
test('erster Lauf legt Status, Projektarten und Projekte im Zeitraum an', async () => {
  const r = await run();
  assert.equal(r.ergebnis, 'ok');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bt_status').get().n, 11);
  assert.deepEqual(db.prepare('SELECT rentman_id FROM bt_projekte ORDER BY rentman_id').all().map(p => p.rentman_id), [1, 2, 4, 5, 6]);
  const p = projekt(db, 1);
  assert.equal(p.name, 'Sommerfest Beispiel GmbH');
  assert.equal(p.kunde_id, kontaktId(db, 200));
  assert.equal(p.kunde_ap_id, apId(db, 300));
  assert.equal(p.ort_id, kontaktId(db, 205));
  assert.equal(statusName(db, p.status_id), 'Bestätigt');
  assert.equal(p.projektleitung, 'Pia Planer');
  assert.equal(p.hinweise, 'ca. 120 Gäste, Firmenfeier');
  assert.equal(p.gaeste, null);
  assert.equal(p.unterprojekte, 1);
  assert.equal(r.zahlen.projekte.rentman, 6);
  assert.deepEqual(r.zahlen.projekte.nicht_uebernommen, { 'älter als 3 Jahre': 1 });
});
test('mehrere Unterprojekte: Status aus dem ersten nach Reihenfolge', ...) // statusName(projekt 4) === 'Anfrage', unterprojekte === 2
test('fehlender Kunde bleibt leer und wird vermerkt', ...) // projekt 5: kunde_id null, fehlende_verweise === 'kunde'
test('zweiter Lauf ändert nichts', ...) // zweiter Lauf: zahlen.projekte.unveraendert === 5, geaendert === 0
test('Projekt fällt aus dem Zeitraum und wird gelöscht', ...) // planperiod_end von 2 auf 2023-01-01 setzen: Zeile weg, zahlen.projekte.geloescht === 1
test('in Rentman gelöschtes Projekt wird markiert', ...) // Projekt 6 aus /projects entfernen: verschwunden_am gesetzt
test('leere Projektliste bei vorhandenen Projekten bricht ab', ...) // zweiter Lauf mit /projects []: ergebnis 'fehler', fehler === LEER, Projekte unverändert
test('Testprojekte fasst der Import nie an', ...) // INSERT herkunft 'app', test 1, name 'Testfeier': nach dem Lauf unverändert vorhanden
test('fetchAll ohne fields schickt keinen Schlüssel fields', ...) // fake.calls für '/projects': kein 'fields' in params
```

- [ ] **Step 3: Run, expect FAIL**
  Run: `node --test test/betrieb-import-projekte.test.js`
  Expected: FAIL, `Cannot find module '../modules/betrieb/import/projekte'`.

- [ ] **Step 4: Implement**
  - `schema.js`: `MIGRATIONS[2]` wie im Abschnitt „Tabellen“, Kommentar „Phase 2a: Projekte und Material (Entwurf docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md)“.
  - `fetch.js`: Parameter ohne `fields`, wenn `fields === null`.
  - `run.js`: `voll` annehmen und an `holen` durchreichen (zusammen mit `db` und `jetzt: start`).
  - `map.js`: die drei Map-Funktionen; Zeiten unverändert als von Rentman geliefert (`text`), `tags` als Text oder Liste verbunden.
  - `import/projekte.js`: `holen` liest `/statuses`, `/projecttypes`, `/crew`, `/subprojects`, `/projects` (ohne `fields`) über `fetchAll` mit `onProgress(path)`. `schreiben`: `pruefeNichtLeer` für `bt_status`, `bt_projektarten`, `bt_projekte`; dann wie `import/kontakte.js`: Projekte außerhalb des Zeitraums (`projektDatum(p) < grenzeVon(jetzt)`), die die App hat, samt Gruppen und Positionen löschen und als `geloescht` zählen; übrige Zeilen mit aufgelösten Verweisen (`rid` über `bt_kontakte`, `bt_ansprechpartner`, `bt_status`, `bt_projektarten` mit `herkunft = 'rentman'`) über `schreibeListe(db, 'bt_projekte', zeilen, { jetzt, rentman: alle.length, nurPruefwert: [...] })`; die `*_rid`-Schlüssel gehen nur in den Prüfwert. `fehlende_verweise`: kommagetrennt `kunde`, `ort`, gesetzt, wenn ein Rentman-Verweis da ist, der Kontakt aber nicht. `zaehleNicht(zahlen, GRUND_ALT, n)`.
  - `index.js`: `createImporter({ db, app, teile: [lager, kontakte, projekte] })`.

- [ ] **Step 5: Run, expect PASS**
  Run: `node --test test/betrieb-import-projekte.test.js test/betrieb-import-lager.test.js test/betrieb-import-kontakte.test.js`
  Expected: alle `ok`.

- [ ] **Step 6: Commit**
  `git add modules/betrieb test/betrieb-fake-rentman.js test/betrieb-import-projekte.test.js && git commit -m "Betrieb 2a: Projekte, Status und Projektarten aus Rentman einlesen" -m "<Attribution>"`

---

### Task 2: Material je Projekt mit Überspringen, voller Lauf

**Files:**
- Modify: `modules/betrieb/import/projekte.js`, `modules/betrieb/import/map.js`, `modules/betrieb/import/nachts.js`, `modules/betrieb/import/importer.js`, `modules/betrieb/routes/import.js`, `modules/betrieb/web/abgleich.html`, `modules/betrieb/web/abgleich.js`
- Modify: `test/betrieb-fake-rentman.js`, `test/betrieb-import-projekte.test.js`, `test/betrieb-import-api.test.js`

**Interfaces:**
- Consumes: Task 1 (`projekte`-Teil, `holen`-Optionen `db`, `jetzt`, `voll`).
- Produces:
  - `map.js`: `mapGruppe(row) -> { rentman_id, name, rang, bemerkung }`, `mapMaterial(row, projekt) -> { rentman_id, artikel_rid, eltern_rid, gruppe_rid, name, menge, menge_gesamt, rang, optional, bemerkung, interne_bemerkung, zeit_von, zeit_bis, preis_cent, rabatt, faktor }` (`projekt` mit `plan_von`, `plan_bis` für die Regel „eigener Zeitraum nur bei Abweichung“).
  - `projekte.js` (Import): `materialNoetig(alt, neu, { jetzt, voll }) -> boolean`; Konstante `UEBERSPRINGEN_TAGE = 14`. Zahlen zusätzlich `projekt_material: { gelesen, uebersprungen, positionen, nicht_uebernommen }`.
  - `nachts.js`: `istVollerLauf(jetzt) -> boolean` (Berliner Wochentag Sonntag).
  - `importer.starten({ voll = false } = {})`; `nachtsPruefen` startet mit `voll: istVollerLauf(jetzt)`.
  - `POST /api/betrieb/import` mit Body `{ voll: true }` startet einen vollen Lauf.
  - Fortschritt: `onProgress('projektmaterial:<i>/<n>')`.

- [ ] **Step 1: Erfundenes Material** in `projekteDaten()`: für Projekt 1 `/projects/1/projectequipmentgroup` (Gruppe 801 „Bar“, 802 „Drinks“ mit `remark` „Abnahme 400 bis 1600“) und `/projects/1/projectequipment`: Set-Position 901 (Artikel 104, `quantity` 2, `quantity_total` 2, Gruppe 801), Kinder 902 (Artikel 100, `parent` `/projectequipment/901`, `quantity` 1, `quantity_total` 2) und 903 (Artikel 102, `quantity` 4, `quantity_total` 8), Position 904 „Maximal-Abnahmemenge“ (Artikel 101, `quantity` 1600, Gruppe 802, `is_option` false), Position 905 mit eigenem Zeitraum (Artikel 100, `quantity` 1, `planperiod_start` 01.06.2026 10:00, `planperiod_end` 02.06.2026 02:00), Position 906 mit `parent` `/projectequipment/999` (nicht in der Liste). Für Projekt 2 eine Gruppe und eine Position; für 4, 5, 6 leere Listen.

- [ ] **Step 2: Failing tests** in `test/betrieb-import-projekte.test.js`:

```js
test('Material: Gruppen, Positionen, Set mit Inhalt, Preise verborgen gespeichert', async () => {
  await run();
  const p = projekt(db, 1);
  const pos = db.prepare('SELECT * FROM bt_projekt_material WHERE projekt_id = ? ORDER BY rang, id').all(p.id);
  const set = pos.find(x => x.rentman_id === 901);
  assert.equal(pos.find(x => x.rentman_id === 903).eltern_id, set.id);
  assert.equal(pos.find(x => x.rentman_id === 903).menge_gesamt, 8);
  assert.equal(pos.find(x => x.rentman_id === 902).zeit_von, null);
  assert.ok(pos.find(x => x.rentman_id === 905).zeit_von);
  assert.equal(db.prepare('SELECT bemerkung FROM bt_projekt_gruppen WHERE rentman_id = 802').get().bemerkung, 'Abnahme 400 bis 1600');
  assert.ok(p.material_gelesen_am);
});
test('Kind ohne Eltern bleibt oben stehen', ...)   // 906: eltern_id null, vorhanden; r.zahlen.projekt_material.nicht_uebernommen deepEqual {}
test('vergangenes unverändertes Projekt wird übersprungen', ...) // erster Lauf 2026-12-13T03:00Z, zweiter Lauf 2026-12-14T03:00Z (Montag; `voll` kommt nur vom Aufrufer, nie aus dem Datum in runImport): kein Aufruf von /projects/2/projectequipment; zahlen.projekt_material.uebersprungen === 1
test('geändertes vergangenes Projekt wird neu gelesen', ...) // modified von Projekt 2 ändern: Aufruf erfolgt
test('kommendes Projekt wird immer gelesen', ...) // Aufruf für Projekt 1 und 6 in jedem Lauf
test('voller Lauf liest alles', ...) // run({ voll: true }): uebersprungen === 0
test('Fehler mitten im Material behält den alten Stand', ...) // erster Lauf ok; dann fake.fail('/projects/1/projectequipment', 2, Object.assign(new Error('x'), { status: 500 })) und Material von Projekt 1 so verlängern, dass es zwei Seiten braucht (PAGE + 1 Positionen): ergebnis 'fehler', fehler === AUSFALL, alle Positionen und Gruppen gleich wie nach dem ersten Lauf
test('Material eines gelöschten Projekts wird mitgelöscht', ...) // Projekt 2 aus dem Zeitraum: keine Gruppen und Positionen mehr mit seiner projekt_id
test('istVollerLauf: Sonntag in Berlin', ...) // istVollerLauf(new Date('2026-12-13T03:30:00Z')) === true (Sonntag), ('2026-12-14T03:30:00Z') === false
```

  In `test/betrieb-import-api.test.js`: „Alles neu lesen startet einen vollen Lauf“: `app.locals.betriebRentmanGet` zählt Aufrufe; `POST /api/betrieb/import` mit `{ voll: true }` → 202, nach Ende ein Aufruf für jedes Projektmaterial. Unsichtbarkeit für Büro, Mitarbeiter, anonym bleibt durch die bestehenden Tests abgedeckt.

- [ ] **Step 3: Run, expect FAIL**
  Run: `node --test test/betrieb-import-projekte.test.js test/betrieb-import-api.test.js`
  Expected: FAIL (keine Zeilen in `bt_projekt_material`, `istVollerLauf` nicht definiert).

- [ ] **Step 4: Implement**
  - `holen`: nach den Listen für jedes Projekt im Zeitraum `materialNoetig` gegen die App-Zeile prüfen (Lesen aus `db` vor der Transaktion). `materialNoetig` ist `true`, wenn `voll`, wenn es keine App-Zeile oder kein `material_gelesen_am` gibt, wenn `plan_bis` nach `jetzt - 14 Tage` liegt, wenn `rentman_geaendert` abweicht oder wenn der Prüfwert des neuen Kopfes vom gespeicherten abweicht. Sonst übersprungen. Für jedes nötige Projekt `fetchAll` auf Gruppen und Positionen (Felder wie im Abschnitt „Feldzuordnung“), `onProgress('projektmaterial:i/n')`. Jeder Fehler wird zum `ImportError` und bricht den Lauf ab.
  - `schreiben`: nach dem Schreiben der Köpfe für jedes gelesene Projekt dessen Gruppen und Positionen löschen und neu einfügen; Positionen in zwei Durchgängen (erst alle einfügen, dann `eltern_id` über `eltern_rid` setzen; ohne gefundene Eltern bleibt `eltern_id` null). `artikel_id` über `bt_artikel.rentman_id` (fehlt der Artikel: null, die Position bleibt mit ihrem Namen). `material_gelesen_am = jetzt`. Zahlen: `gelesen`, `uebersprungen`, `positionen` (Summe in der App für Rentman-Projekte).
  - `nachts.js`: `istVollerLauf` über `Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', weekday: 'short' })` gleich `Sun`.
  - `importer.js`: `starten({ voll })` reicht `voll` an `runImport`; `nachtsPruefen` nutzt `istVollerLauf(jetzt)`.
  - `routes/import.js`: `importer.starten({ voll: (req.body || {}).voll === true })`.
  - `web/abgleich.*`: Knopf „Alles neu lesen“ neben „Jetzt importieren“ (`POST` mit `{ voll: true }`); Fortschritt `projektmaterial:i/n` als „Projektmaterial i von n“; `STAND` um `/statuses` „Status“, `/projecttypes` „Projektarten“, `/crew` „Projektleitung“, `/subprojects` „Unterprojekte“ ergänzen; `LISTE` um `status` „Status“, `projektarten` „Projektarten“, `projekte` „Projekte“; Zeile für `projekt_material` als „Projektmaterial: g gelesen, u übersprungen“.

- [ ] **Step 5: Run, expect PASS**
  Run: `node --test test/betrieb-import-projekte.test.js test/betrieb-import-api.test.js test/betrieb-abgleich-ui.test.js`
  Expected: alle `ok`.

- [ ] **Step 6: Commit**
  `git commit -m "Betrieb 2a: Material je Projekt einlesen, unveränderte vergangene Projekte überspringen"`

---

### Task 3: Ansicht Projekte (Liste, Detail, Material), schreibgeschützt

**Files:**
- Create: `modules/betrieb/projekte.js`, `modules/betrieb/routes/projekte.js`, `modules/betrieb/web/projekte.html`, `modules/betrieb/web/projekte.js`, `modules/betrieb/web/projekt.html`, `modules/betrieb/web/projekt.js`
- Modify: `modules/betrieb/index.js`, `modules/betrieb/web/index.html`, `modules/betrieb/web/betrieb.css`
- Create: `test/betrieb-projekte-api.test.js`, `test/betrieb-projekte-ui.test.js`

**Interfaces:**
- Consumes: Tabellen aus Task 1 und 2; `rentmanWebUrl`, `LagerError`, `MAX_LISTE` aus `lager.js`; `normSuche`.
- Produces (`modules/betrieb/projekte.js`):
  - `zeitplan(p) -> [{ abschnitt: 'Aufbau'|'Service'|'Abbau', von, bis }]` (Abschnitte mit gleichen Zeiten oder fehlender Zeit entfallen).
  - `mengeVon(pos) -> number` (`menge_gesamt ?? menge`).
  - `listProjekte(db, { q, filter = 'kommend', statusId, jetzt = new Date() }) -> { gesamt, projekte: [{ id, nummer, name, datum, ort, status, test, herkunft }] }`; `filter` in `kommend|vergangen|test|alle`; kommend = `plan_bis >= jetzt` aufsteigend nach `plan_von`, vergangen = `plan_bis < jetzt` absteigend, test = `herkunft = 'app'`, alle absteigend; ohne `verschwunden_am`; höchstens `MAX_LISTE`.
  - `getProjekt(db, id) -> null | { id, nummer, name, status: { id, name }, art: { id, name }, test, herkunft, kopieVon, kunde: { id, name } | null, kundeAp: { id, name, telefon, handy, email } | null, ort: { id, name, strasse, hausnummer, plz, ort } | null, ortAp, projektleitung, schlagworte, zeitplan, planVon, planBis, gaeste, anlass, hinweise, rentmanUrl, gruppen: [{ id, name, bemerkung, positionen: [Position] }], ohneGruppe: [Position] }` mit `Position = { id, artikelId, name, menge, optional, bemerkung, interneBemerkung, von, bis, kinder: [Position] }`. `Position.menge = mengeVon(pos)`. Preise, Rabatt, Faktor kommen **nicht** in die Antwort.
  - `listen(db) -> { status: [{ id, name }], arten: [{ id, name }] }`.
  - Routen: `GET /api/betrieb/projekte`, `GET /api/betrieb/projekte/listen`, `GET /api/betrieb/projekte/:id` (404 `{ error: 'Projekt nicht gefunden.' }`).
  - `rentmanUrl = rentmanWebUrl('projects', rentman_id)`.

- [ ] **Step 1: Failing API tests** in `test/betrieb-projekte-api.test.js` (Aufbau wie `test/betrieb-lager-api.test.js`, Import mit `[lager, kontakte, projekte]` und `projekteDaten()`; Uhr: Funktionen bekommen `jetzt` aus `app.locals.betriebJetzt`, falls gesetzt, Test setzt `new Date('2026-12-13T12:00:00Z')`):

```js
test('Projekte sind für alle anderen unsichtbar', ...) // assertInvisible für anon, max, buero auf GET /api/betrieb/projekte, /projekte/listen, /projekte/:id
test('Liste kommend, vergangen, alle, Suche über Kunde und Ort', async () => {
  let r = (await dev.call('GET', '/api/betrieb/projekte?filter=kommend')).json;
  assert.deepEqual(r.projekte.map(p => p.nummer), ['1006']);   // nur Projekt 6 liegt nach dem 13.12.2026
  r = (await dev.call('GET', '/api/betrieb/projekte?filter=vergangen')).json;
  assert.equal(r.projekte[0].nummer, '1001');
  r = (await dev.call('GET', `/api/betrieb/projekte?filter=alle&q=${encodeURIComponent('gartenhalle')}`)).json;
  assert.ok(r.projekte.every(p => p.ort === 'Gartenhalle'));
});
test('Detail mit Zeitplan, Hinweisen und Material ohne Preise', async () => {
  const d = (await dev.call('GET', `/api/betrieb/projekte/${pid(1)}`)).json;
  assert.deepEqual(d.zeitplan.map(z => z.abschnitt), ['Aufbau', 'Service', 'Abbau']);
  assert.equal(d.hinweise, 'ca. 120 Gäste, Firmenfeier');
  const set = d.gruppen[0].positionen[0];
  assert.deepEqual(set.kinder.map(k => k.menge), [2, 8]);
  assert.ok(!JSON.stringify(d).includes('preis'));
  assert.ok(!JSON.stringify(d).includes('rabatt'));
});
test('Zeitplan ohne Aufbau und Abbau, wenn Planung gleich Nutzung', ...) // Projekt 6: ['Service']
test('unbekanntes Projekt ergibt 404 mit Text', ...)
```

  Number format: Rentman `number` als Text speichern; in `projekteDaten()` die Nummern 1001 bis 1006.

- [ ] **Step 2: Run, expect FAIL**
  Run: `node --test test/betrieb-projekte-api.test.js`
  Expected: FAIL mit 404 für den Entwickler auf `/api/betrieb/projekte`.

- [ ] **Step 3: Implement** `projekte.js` (Lesen), `routes/projekte.js` mit `handle` wie in `routes/lager.js` (Fehlerklasse `LagerError` wiederverwenden), Registrierung in `index.js` (`require('./routes/projekte').register(api, { db, app })`). In `index.js` eine Hilfe `jetzt = () => app.locals.betriebJetzt || new Date()` an die Routen geben.

- [ ] **Step 4: Run, expect PASS**
  Run: `node --test test/betrieb-projekte-api.test.js test/betrieb-api.test.js`
  Expected: alle `ok`.

- [ ] **Step 5: Failing UI test** in `test/betrieb-projekte-ui.test.js` (Aufbau wie `test/betrieb-lager-ui.test.js`):

```js
test('Projektliste und Detail am Handy und am Desktop', async () => {
  for (const width of [390, 1280]) {
    const { page, errors, context } = await open('dev', '/betrieb/projekte.html?filter=alle', width);
    await page.waitForSelector('#projektList .list-row');
    await page.click('#projektList a[href*="projekt.html"]');
    await page.waitForSelector('#zeitplan');
    assert.match(await page.textContent('#zeitplan'), /Aufbau/);
    await page.click('.bt-set-toggle');
    await page.waitForSelector('.bt-set-kinder:not(.hidden)');
    assert.equal(await page.locator('#editBtn').count(), 0);   // importiert: keine Bearbeiten-Knöpfe
    assert.deepEqual(errors, []);
    await context.close();
  }
});
test('Büro bekommt 404 auf den Seiten', ...) // /betrieb/projekte.html und /betrieb/projekt.html?id=1 mit status 404
```

- [ ] **Step 6: Run, expect FAIL**, dann **Implement** die Seiten: Aufbau und Kopfzeile wie `web/lager.html` (`‹ Projekte (Test)`, `.page-head`), Suche, Filter `kommend|vergangen|Test|alle` als Knopfgruppe, Status-Auswahl aus `/projekte/listen`; Handy: Datum, Name, Status untereinander (`.list-row`), ab 1100 px als Tabelle. Detail: Kopf (Name, Nr., Status, Art, Schild „Test“ oder „Rentman“ über `BT.tag`), „In Rentman öffnen“ nur mit `rentmanUrl`, Kunde und Ort mit Ansprechpartnern, `#zeitplan` (Datum und Uhrzeit `de-DE`), Gästezahl, Anlass, Hinweise (Zeilenumbrüche erhalten, `BT.esc`), Material nach Gruppen, Sets mit `.bt-set-toggle` aufklappbar (`.bt-set-kinder`). `index.html`: Link „Projekte“ (`/betrieb/projekte.html`, Text „Projekte mit Zeitplan und Material“) als erster Eintrag.

- [ ] **Step 7: Run, expect PASS**
  Run: `node --test test/betrieb-projekte-ui.test.js test/betrieb-ui.test.js`
  Expected: alle `ok`. Zusätzlich Bildschirmfotos 390 und 1280 px, Hell und Dunkel, ansehen.

- [ ] **Step 8: Commit**
  `git commit -m "Betrieb 2a: Projekte ansehen (Liste, Detail, Material)"`

---

### Task 4: Testprojekte anlegen, kopieren, ändern, löschen, Material bearbeiten

**Files:**
- Modify: `modules/betrieb/projekte.js`, `modules/betrieb/routes/projekte.js`, `modules/betrieb/lager.js`, `modules/betrieb/web/projekte.html`, `modules/betrieb/web/projekte.js`, `modules/betrieb/web/projekt.html`, `modules/betrieb/web/projekt.js`
- Modify: `test/betrieb-projekte-api.test.js`, `test/betrieb-projekte-ui.test.js`, `test/betrieb-lager-api.test.js`

**Interfaces:**
- Consumes: Task 3 (`getProjekt`, `listen`); `bt_set_inhalt`.
- Produces (`projekte.js`):
  - `createTestProjekt(db, body) -> id`, `updateTestProjekt(db, id, body)`, `deleteTestProjekt(db, id)`, `kopiereProjekt(db, id) -> id`.
  - Body: `{ name, statusId, artId, kundeId, kundeApId, ortId, ortApId, aufbauVon, serviceVon, serviceBis, abbauBis, gaeste, anlass, hinweise }`. Zeiten als ISO-Text (Browser rechnet `datetime-local` mit `new Date(v).toISOString()` um) → `plan_von = aufbauVon`, `nutzung_von = serviceVon`, `nutzung_bis = serviceBis`, `plan_bis = abbauBis`.
  - Prüfung (`LagerError(400, …)`): Name Pflicht, höchstens 200 Zeichen („Bitte einen Namen angeben.“, „Der Name ist zu lang.“); alle vier Zeiten Pflicht und `aufbauVon <= serviceVon < serviceBis <= abbauBis` („Bitte den Zeitplan vollständig und in der richtigen Reihenfolge angeben.“); Verweise müssen existieren („Kunde nicht gefunden.“ usw.), Ansprechpartner muss zum Kontakt gehören („Der Ansprechpartner gehört nicht zum Kunden.“); `gaeste` ganze Zahl ab 0 oder leer; `anlass` höchstens 200, `hinweise` höchstens 4000 Zeichen. Status und Art dürfen leer sein.
  - Importierte Projekte: `LagerError(409, 'Importierte Daten sind schreibgeschützt.')` bei Ändern, Löschen und jedem Materialschritt.
  - `addGruppe(db, projektId, { name }) -> id`, `updateGruppe(db, gruppeId, { name })`, `deleteGruppe(db, gruppeId)` (mit Positionen und Kindern).
  - `addMaterial(db, gruppeId, { artikelId, menge }) -> id`: Menge Zahl größer 0 („Die Menge muss größer als 0 sein.“); Artikel muss existieren und darf nicht verschwunden sein; Set bringt seinen Inhalt aus `bt_set_inhalt` als Kinder mit (`menge = inhalt.menge * menge`); `menge_gesamt = menge` bei allen App-Positionen.
  - `updateMaterial(db, materialId, { menge })`: setzt `menge` und `menge_gesamt`; bei einem Set-Kopf werden `menge` und `menge_gesamt` der Kinder im selben Verhältnis neu berechnet (Faktor `neu / alt` der Kopf-Menge).
  - `deleteMaterial(db, materialId)` löscht Kinder mit.
  - `kopiereProjekt`: Kopf, Gruppen, Positionen mit `eltern_id`-Bezug; `herkunft 'app'`, `test 1`, `rentman_id`, `pruefwert`, `rentman_geaendert`, `material_gelesen_am` leer; Preise werden nicht mitkopiert; `kopie_von = original.herkunft === 'rentman' ? original.id : original.kopie_von`.
  - `lager.js` `deleteTestArtikel`: löscht zusätzlich Positionen mit diesem Artikel in Testprojekten samt ihren Kindern.
  - Routen: `POST /api/betrieb/projekte` → `{ id }`; `PUT /api/betrieb/projekte/:id`; `DELETE /api/betrieb/projekte/:id`; `POST /api/betrieb/projekte/:id/kopie` → `{ id }`; `POST /api/betrieb/projekte/:id/gruppen` → `{ id }`; `PUT|DELETE /api/betrieb/projekt-gruppen/:gid`; `POST /api/betrieb/projekt-gruppen/:gid/material` → `{ id }`; `PUT|DELETE /api/betrieb/projekt-material/:mid`.

- [ ] **Step 1: Failing tests** in `test/betrieb-projekte-api.test.js`:

```js
test('Testprojekt-Routen sind für alle anderen unsichtbar', ...) // assertInvisible für alle neuen Routen und Methoden
test('Testprojekt anlegen, ändern, löschen', async () => {
  const body = { name: 'Testfeier', kundeId: kid(200), ortId: kid(205), aufbauVon: '2027-03-01T13:00:00.000Z', serviceVon: '2027-03-01T17:00:00.000Z', serviceBis: '2027-03-01T22:00:00.000Z', abbauBis: '2027-03-02T00:00:00.000Z', gaeste: 80, anlass: 'Jubiläum' };
  const { id } = (await dev.call('POST', '/api/betrieb/projekte', body)).json;
  let d = (await dev.call('GET', `/api/betrieb/projekte/${id}`)).json;
  assert.equal(d.test, true); assert.equal(d.gaeste, 80);
  assert.equal((await dev.call('PUT', `/api/betrieb/projekte/${id}`, { ...body, name: 'Testfeier 2' })).status, 200);
  assert.equal((await dev.call('DELETE', `/api/betrieb/projekte/${id}`)).status, 200);
  assert.equal((await dev.call('GET', `/api/betrieb/projekte/${id}`)).status, 404);
  assert.equal(P.db.prepare('SELECT COUNT(*) n FROM bt_projekt_material WHERE projekt_id = ?').get(id).n, 0);
});
test('Prüfung: Zeitplan in falscher Reihenfolge, Ansprechpartner fremd', ...) // 400 mit den Texten aus Interfaces
test('importiertes Projekt ist schreibgeschützt', ...) // PUT, DELETE, POST gruppen auf pid(1): 409
test('Kopie übernimmt Kopf und Material, merkt sich das Original', ...) // kopie: test true, kopieVon === pid(1), gleiche Struktur (Set mit 2 Kindern), keine preis_cent in der DB-Zeile
test('Set hinzufügen bringt den Inhalt mit, Menge ändern rechnet die Kinder um', ...) // Set 104 Menge 2: Kinder 100 x2, 102 x8; Menge auf 1: Kinder 1 und 4
test('Gruppe löschen entfernt ihre Positionen samt Kindern', ...)
test('Kopie überlebt das Löschen des Originals', ...) // Kopie von Projekt 2, dann Projekt 2 aus dem Zeitraum importieren: Kopie per GET 200, PUT 200
```

  In `test/betrieb-lager-api.test.js`: „Testartikel löschen räumt Positionen in Testprojekten auf“.

- [ ] **Step 2: Run, expect FAIL**
  Run: `node --test test/betrieb-projekte-api.test.js test/betrieb-lager-api.test.js`
  Expected: FAIL (404 auf `POST /api/betrieb/projekte` für den Entwickler).

- [ ] **Step 3: Implement** die Funktionen und Routen; jede Änderung mit mehreren Zeilen in `db.transaction`; `suchtext` wie beim Import; `geaendert_am = datetime('now')`.

- [ ] **Step 4: Run, expect PASS**
  Run: `node --test test/betrieb-projekte-api.test.js test/betrieb-lager-api.test.js`
  Expected: alle `ok`.

- [ ] **Step 5: Failing UI test** in `test/betrieb-projekte-ui.test.js`: „Testprojekt anlegen, Set hinzufügen, löschen (390 und 1280 px)“: Knopf `#newBtn` öffnet Dialog `#projektDialog`, Felder ausfüllen (Name, vier Zeiten), speichern, auf der Detailseite `#addGruppeBtn`, Gruppe „Bar“, Artikelsuche `#artikelSuche` „Cocktailbar“, Menge 2, hinzufügen, Set mit zwei Kindern sichtbar, `#deleteBtn` mit Rückfrage, zurück in der Liste ohne den Eintrag; außerdem „Als Testprojekt kopieren“ auf einem importierten Projekt führt zur Detailseite der Kopie mit Schild „Test“.

- [ ] **Step 6: Run, expect FAIL**, dann **Implement**: Liste mit Knopf „Testprojekt anlegen“; Detail eines Testprojekts mit „Bearbeiten“ (`#editBtn`, gleicher Dialog), „Löschen“ (`#deleteBtn`, Rückfrage mit Namen), je Gruppe „Artikel hinzufügen“ (Suche über `GET /api/betrieb/artikel?q=`), Menge je Position änderbar (Zahlfeld, Speichern beim Verlassen), Entfernen je Position; importiertes Projekt mit „Als Testprojekt kopieren“. Dialog über `BT.openDialog`; Kunde und Ort als Suche über `GET /api/betrieb/kontakte?liste=kunden|orte&q=` (vorhandene Route aus Phase 1), Ansprechpartner aus dem Kontakt-Detail.

- [ ] **Step 7: Run, expect PASS**
  Run: `node --test test/betrieb-projekte-ui.test.js`
  Expected: alle `ok`; Bildschirmfotos ansehen (390, 1280, Hell, Dunkel).

- [ ] **Step 8: Commit**
  `git commit -m "Betrieb 2a: Testprojekte anlegen, kopieren, ändern und löschen"`

---

### Task 5: Anzahl im Lager, „Ohne Anzahl“, Belegung und Überbuchungen

**Files:**
- Create: `modules/betrieb/belegung.js`, `modules/betrieb/web/ueberbuchungen.html`, `modules/betrieb/web/ueberbuchungen.js`, `test/betrieb-belegung.test.js`
- Modify: `modules/betrieb/lager.js`, `modules/betrieb/routes/lager.js`, `modules/betrieb/routes/projekte.js`, `modules/betrieb/projekte.js`, `modules/betrieb/web/lager.html`, `modules/betrieb/web/lager.js`, `modules/betrieb/web/projekte.js`, `modules/betrieb/web/projekt.js`, `modules/betrieb/web/index.html`
- Modify: `test/betrieb-lager-api.test.js`, `test/betrieb-projekte-api.test.js`, `test/betrieb-projekte-ui.test.js`, `test/betrieb-lager-ui.test.js`

**Interfaces:**
- Consumes: `createArtResolver` (`lager.js`), `mengeVon` (`projekte.js`), Tabellen aus Task 1.
- Produces:
  - `lager.js`: `artOf` in dieser Reihenfolge: Testartikel eigene Angabe; Regel am Artikel; Rentman-Miete → `miete`; Regel am Ordner; Grundregel `verbrauch`. `setArtRegel` erlaubt `miete` nur für `ziel = 'artikel'` („Mietmaterial lässt sich nur je Artikel einstellen.“), bei Rentman-Mietartikeln `verbrauch` oder `leistung`; der frühere Fehler „Mietmaterial ist immer Mietmaterial.“ entfällt. `getArtikel` liefert zusätzlich `anzahl: { wert, quelle: 'app'|'rentman'|null, appWert }`. `setAnzahl(db, artikelId, anzahl)` mit `anzahl` ganze Zahl ab 0 oder `null` (löscht); nur bei Art `miete` („Eine Anzahl gibt es nur für Mietmaterial.“).
  - `belegung.js`:
    - `BELEGT = ['Bestätigt', 'Gepackt', 'Am Veranstaltungsort', 'Retour']`, `VORGEMERKT = ['Option']`.
    - `anzahlVon(artRow, art, appAnzahl) -> { wert, quelle }`: nur bei `art === 'miete'`; App-Anzahl vor `bt_artikel.menge`; Rentman-Menge 0 oder leer zählt als keine Anzahl (`quelle null`).
    - `belegung(db, { von, bis, testProjektId = null, artikelIds = null }) -> [{ artikelId, name, anzahl, quelle, fest, mitOptionen, stufe: 'ueberbucht'|'knapp', von, bis, projekte: [{ id, nummer, name, menge, vorgemerkt, test }] }]`, nur Artikel mit Stufe, sortiert nach `von`.
    - `ueberbuchungen(db, jetzt) -> belegung(db, { von: jetzt, bis: jetzt + 12 Monate })`.
    - `warnungenJeProjekt(db, jetzt) -> Map<projektId, { ueberbucht, knapp }>`.
    - `ohneAnzahl(db, jetzt) -> [{ id, name, gebuchtKommend }]`: Mietartikel (nicht Set, nicht archiviert, nicht verschwunden) ohne Anzahl, zuerst mit `gebuchtKommend > 0` (Zahl echter kommender Projekte mit belegendem oder vorgemerktem Status), dann nach Name.
  - Routen: `PUT /api/betrieb/artikel/:id/anzahl` `{ anzahl }`; `GET /api/betrieb/ohne-anzahl`; `GET /api/betrieb/ueberbuchungen`; `GET /api/betrieb/projekte` liefert je Projekt `warnung: { ueberbucht, knapp }` (nur bei `filter=kommend` und `alle`); `GET /api/betrieb/projekte/:id` liefert `belegung: [...]` für die Artikel dieses Projekts (bei Testprojekten mit `testProjektId`).

  Belegung (Algorithmus, den Signatur und Tests nicht festlegen):

```text
Positionen sammeln: Projekte ohne verschwunden_am, Status in BELEGT oder VORGEMERKT;
  echte Projekte immer, Testprojekte nur das mit testProjektId; hat es kopie_von, fällt dieses Original weg.
  Zeilen mit Kindern (Set-Köpfe) zählen nie; Kinder eines optionalen Kopfs sind selbst vorgemerkt.
  Menge = mengeVon(pos); Zeitraum = zeit_von/zeit_bis der Position, sonst plan_von/plan_bis des Projekts;
  vorgemerkt = Status in VORGEMERKT oder optional (geerbt).
  Nur Artikel mit anzahl.wert > 0 und Zeitraum, der [von, bis) schneidet.
Je Artikel: Ereignisse (+menge bei Beginn, -menge bei Ende), sortiert nach Zeit, bei gleicher Zeit Ende vor Beginn.
  Durchlauf mit zwei Summen: fest (nur nicht vorgemerkt) und alle.
  fest > anzahl → 'ueberbucht'; sonst alle > anzahl → 'knapp'.
  von/bis = erstes Zeitfenster mit dem Höchststand der entscheidenden Summe;
  projekte = alle Positionen, deren Zeitraum dieses Fenster schneidet (je Projekt zusammengefasst).
```

- [ ] **Step 1: Failing tests** in `test/betrieb-belegung.test.js` (`:memory:`-DB, Zeilen direkt einfügen: Status-Namen, Artikel 100 „Barmodul Eiche“ als Rentman-Miete mit `menge` 8, zwei bis drei Projekte mit Positionen):

```js
test('Überbuchung: zwei bestätigte Projekte gleichzeitig über der Anzahl', ...) // Anzahl 2 (bt_anzahl), Projekt A 2 Stück, B 1 Stück, überlappend: stufe 'ueberbucht', fest 3, quelle 'app'
test('Ende gleich Beginn überschneidet nicht', ...) // A bis 15:00, B ab 15:00, je 2 bei Anzahl 2: []
test('Position über Mitternacht zählt durchgehend', ...) // eigener Zeitraum 22:00 bis 02:00, zweites Projekt 01:00 bis 03:00: ueberbucht
test('Option und optionale Position machen nur knapp', ...) // A bestätigt 2, B Option 1: 'knapp'; B bestätigt, Position optional: 'knapp'
test('Anfrage, Annulliert und Abgerundet belegen nichts', ...)
test('Set-Kopf zählt nicht, Kinder zählen', ...) // Set-Kopf mit Artikel 104 (Anzahl 1) und Kind Artikel 100: nur 100 erscheint
test('Testprojekt zählt nur in seiner eigenen Ansicht und ersetzt sein Original', ...) // echt A 2 Stück; Kopie von A mit 2 Stück plus Test B 1 Stück: ohne testProjektId keine Meldung für Tests; mit testProjektId = Kopie: fest 2 (A ersetzt), nicht 4
test('Anzahl aus Rentman, wenn keine in der App', ...) // bt_anzahl leer, menge 1: quelle 'rentman'
test('Anzahl ruht bei Verbrauch', ...) // Anzahl 2 gesetzt, dann Art-Regel 'verbrauch' am Artikel: keine Meldung, nicht in ohneAnzahl, bt_anzahl-Zeile bleibt; Regel löschen: Meldung wieder da
test('Ohne Anzahl: gebuchtes kommendes Material zuerst', ...)
```

  In `test/betrieb-lager-api.test.js`: Anzahl setzen und löschen (`PUT …/anzahl` mit 3, dann `null`), 400 bei Verbrauchsartikel und bei `-1` oder `1.5`; `PUT /api/betrieb/art-regeln` mit `{ ziel: 'artikel', id: Glühwein, art: 'miete' }` → 200 und Detail zeigt `art: 'miete'`; `{ ziel: 'ordner', …, art: 'miete' }` → 400; Rentman-Mietartikel auf `verbrauch` → 200; Unsichtbarkeit der neuen Routen für anon, max, buero.
  In `test/betrieb-projekte-api.test.js`: „Überbuchung im Testprojekt bauen und erkennen“: Anzahl für Artikel 100 auf 1, Testprojekt am selben Abend wie Projekt 1 (bestätigt) mit Barmodul Eiche 1 Stück und Status Bestätigt: `GET /projekte/:test` liefert `belegung[0].stufe === 'ueberbucht'`; für diesen Test `app.locals.betriebJetzt = new Date('2026-05-01T00:00:00Z')`. Projekt 1 bucht Artikel 100 über 902 (2 Stück) und 905 (1 Stück) gleichzeitig, ist also bei Anzahl 1 schon allein überbucht: `GET /ueberbuchungen` enthält Projekt 1, aber nie das Testprojekt. Danach Anzahl 3 setzen: `GET /ueberbuchungen` leer, die Ansicht des Testprojekts weiter `ueberbucht` (3 + 1 > 3).

- [ ] **Step 2: Run, expect FAIL**
  Run: `node --test test/betrieb-belegung.test.js test/betrieb-lager-api.test.js test/betrieb-projekte-api.test.js`
  Expected: FAIL, `Cannot find module '../modules/betrieb/belegung'`.

- [ ] **Step 3: Implement** `belegung.js`, die Änderungen in `lager.js` und die Routen. Zeiten immer mit `Date.parse` vergleichen, nie als Text.

- [ ] **Step 4: Run, expect PASS**
  Run: `node --test test/betrieb-belegung.test.js test/betrieb-lager-api.test.js test/betrieb-projekte-api.test.js`
  Expected: alle `ok`.

- [ ] **Step 5: Failing UI tests**: in `test/betrieb-lager-ui.test.js` „Anzahl im Lager eintragen“ (Detail eines Mietartikels zeigt `#anzahlFeld` mit Herkunft „aus Rentman“, Eingabe 3, Speichern, Herkunft „in der App“; Abschnitt `#ohneAnzahlList` vorhanden); in `test/betrieb-projekte-ui.test.js` „Überbuchungen am Handy und am Desktop“ (`/betrieb/ueberbuchungen.html` zeigt eine Zeile mit `.st-chip`, Text „überbucht“, Link zum Projekt; Projektliste zeigt in der Warnungsspalte „1 überbucht“).

- [ ] **Step 6: Run, expect FAIL**, dann **Implement**: Lager-Detail „Anzahl im Lager“ nur bei Mietmaterial (Zahlfeld, Herkunft als Text, „Leeren“ setzt `null`), Art-Auswahl je Artikel um „Mietmaterial“ ergänzt; Abschnitt „Ohne Anzahl“ in `lager.html` (Name, „in N kommenden Projekten gebucht“). `ueberbuchungen.html`: je Zeile Artikel, Zeitraum, „belegt X von Y“, Schild `st-open` „überbucht“ oder `st-todo` „knapp“, betroffene Projekte als Links. Projektliste: Warnungsspalte; Detail: je Position mit Artikel in `belegung` das Schild. `index.html`: Link „Überbuchungen“ (Text „Mietmaterial der nächsten 12 Monate“).

- [ ] **Step 7: Run, expect PASS**
  Run: `node --test test/betrieb-lager-ui.test.js test/betrieb-projekte-ui.test.js`
  Expected: alle `ok`; Bildschirmfotos ansehen.

- [ ] **Step 8: Commit**
  `git commit -m "Betrieb 2a: Anzahl im Lager, Belegung und Überbuchungen"`

---

### Task 6: Abgleich, Auffällig, Stichprobe, Testprotokoll 2a, Doku

**Files:**
- Modify: `modules/betrieb/abgleich.js`, `modules/betrieb/routes/abgleich.js`, `modules/betrieb/web/abgleich.html`, `modules/betrieb/web/abgleich.js`, `CLAUDE.md`, `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md`
- Modify: `test/betrieb-abgleich.test.js`, `test/betrieb-abgleich-ui.test.js`

**Interfaces:**
- Consumes: `projektDatum` (`einteilen.js`), `ohneAnzahl`, `BELEGT`, `VORGEMERKT` (`belegung.js`), `mapProjekt`, `mapMaterial` (`map.js`).
- Produces:
  - `LISTEN` um `status`, `projektarten`, `projekte` ergänzt (App-Anzahl je `herkunft = 'rentman' AND verschwunden_am IS NULL`).
  - `abgleich(db, jetzt)` liefert zusätzlich `material: { positionen, gelesen, uebersprungen }`, `hinweise: { gefuellt, von }` und `auffaellig: [{ projektId, nummer, name, gruende: string[] }]` mit den Gründen „Datum vor 2022“, „Datum mehr als 2 Jahre in der Zukunft“ (je über `projektDatum` mit `plan_bis`/`angelegt_am`), „mehrere Unterprojekte“, „Kunde fehlt“, „Ort fehlt“ (aus `fehlende_verweise`), „Mietmaterial ohne Anzahl“ (kommendes echtes Projekt mit belegendem oder vorgemerktem Status bucht einen Artikel aus `ohneAnzahl`).
  - `stichprobe` hängt `{ liste: 'projekte', geprueft, unterschiede }` an: 10 zufällige Rentman-Projekte, je `GET /projects/{rid}` (Felder `nummer`, `name`, `plan_von`, `plan_bis`, `nutzung_von`, `nutzung_bis`, `kunde_rid`, `ort_rid`, `hinweise`) und `fetchAll` auf `/projects/{rid}/projectequipment` (je Position nach `rentman_id`: vorhanden, `name`, `menge`, `menge_gesamt`, `artikel_rid`, `eltern_rid`, `optional`). Fehlt eine Position auf einer Seite, ist das ein Unterschied `feld: 'vorhanden'`.
  - `TESTPROTOKOLL_2A` mit den 8 Punkten aus Spec 7 (Schlüssel `import_knopf`, `zweiter_lauf`, `anzahlen`, `stichprobe`, `hand_events`, `anzahl_ueberbuchung`, `testprojekte`, `unsichtbar`; Texte wörtlich aus Spec 7, gekürzt auf den ersten Satz). `leseProtokoll(db, nr = '1')`, `setzeProtokoll(db, key, erledigt, jetzt = new Date(), nr = '1')`; Meta-Schlüssel `testprotokoll_2a`.
  - Routen `GET|PUT /api/betrieb/testprotokoll/:nr` mit `nr` in `1|2a` (sonst 404 mit JSON `{ error: 'Unbekanntes Testprotokoll.' }`).

- [ ] **Step 1: Failing tests** in `test/betrieb-abgleich.test.js`:

```js
test('Abgleich zählt Projekte und erklärt die älteren', ...) // liste 'projekte': rentman 6, app 5, nichtUebernommen { 'älter als 3 Jahre': 1 }, erklaert true
test('Auffällig nennt Unterprojekte, fehlenden Kunden und Mietmaterial ohne Anzahl', ...) // Projekt 4 'mehrere Unterprojekte', Projekt 5 'Kunde fehlt'; kommendes Projekt mit Mietartikel ohne Anzahl: 'Mietmaterial ohne Anzahl'
test('Auffällig: Datum vor 2022 und weit in der Zukunft', ...)
test('Hinweise gefüllt: n von m', ...)
test('Stichprobe Projekte ohne Unterschied, dann mit geänderter Menge', ...) // nach Import: unterschiede []; fake.data['/projects/1/projectequipment'][1].quantity_total = 9: Unterschied feld 'menge_gesamt'
test('Testprotokoll 2a getrennt von Phase 1', ...) // PUT /testprotokoll/2a key 'anzahl_ueberbuchung': 200; /testprotokoll/1 bleibt unverändert; /testprotokoll/3: 404
test('neue Abgleich-Routen sind für alle anderen unsichtbar', ...)
```

- [ ] **Step 2: Run, expect FAIL**
  Run: `node --test test/betrieb-abgleich.test.js`
  Expected: FAIL (keine Liste `projekte`, 404 für `/testprotokoll/2a`).

- [ ] **Step 3: Implement** in `abgleich.js` und `routes/abgleich.js`. Abgleich-Seite: Zeilen für Status, Projektarten, Projekte; „Materialpositionen: N (zuletzt g gelesen, u übersprungen)“; „Hinweise gefüllt: n von m“ (bei 0 von m > 0 Schild `st-open` „Rentman liefert keine Bemerkung“); Abschnitt „Auffällig“ (Nr., Name als Link, Gründe); Stichprobe zeigt den Block „Projekte“; zweites Testprotokoll „Testprotokoll 2a“ unter dem von Phase 1.

- [ ] **Step 4: Run, expect PASS**
  Run: `node --test test/betrieb-abgleich.test.js test/betrieb-abgleich-ui.test.js`
  Expected: alle `ok`.

- [ ] **Step 5: Doku**
  - `CLAUDE.md`, Absatz Rentman-Ablösung: neuer Satz „**Phase 2a (Projekte und Material**, Entwurf `docs/superpowers/specs/2026-12-14-betrieb-phase-2a-design.md`, Plan `docs/superpowers/plans/2026-12-14-betrieb-phase-2a.md`): …“ mit Tabellen (`MIGRATIONS[2]`), Import-Teil `projekte` (Material je Projekt, Überspringen vergangener unveränderter Projekte, voller Lauf in der Nacht auf Sonntag und über „Alles neu lesen“), `projekte.js`, `belegung.js` (belegende Status, genaue Uhrzeit, Testprojekte nur in eigener Ansicht), Seiten `projekte.html`, `projekt.html?id=`, `ueberbuchungen.html`, Anzahl im Lager (`bt_anzahl`), Testprotokoll `bt_meta.testprotokoll_2a`, Uhr in Tests `app.locals.betriebJetzt`.
  - Gesamtkonzept: in der Phasentabelle bei Phase 2 vermerken „aufgeteilt in 2a, 2b, 2c (Entwurf 2a vom 14.12.2026)“.

- [ ] **Step 6: Volle Prüfung**
  - Run: volle Testreihe (Global Constraints). Expected: `fail 0`.
  - Run: `LC_ALL=C.UTF-8 grep -rnP "\x{2014}|\x{2013}" modules/betrieb test/betrieb-* CLAUDE.md docs/superpowers/plans/2026-12-14-betrieb-phase-2a.md`. Expected: keine Ausgabe.
  - Run: `git diff --stat main -- public/`. Expected: keine Ausgabe (nichts in `public/` geändert).

- [ ] **Step 7: Commit und Push**
  `git commit -m "Betrieb 2a: Abgleich, Auffällig, Stichprobe und Testprotokoll für Projekte"`, dann Push mit der Schleife aus Global Constraints.

---

## Nach dem Bau

- Abschließende Prüfung des ganzen Branches, dann **einmal** beim Inhaber fragen, ob veröffentlicht werden soll.
- Nach dem ersten versteckten Lauf live (Spec 11): Abgleich ansehen. Zeigt „Hinweise gefüllt“ 0, kommt die Bemerkung über ein anderes Feld; das klärt ein kleiner Folgeschritt an einem bekannten Event. Ebenso, ob `quantity_total` bei Set-Inhalten der Menge der Eventmappe entspricht.
