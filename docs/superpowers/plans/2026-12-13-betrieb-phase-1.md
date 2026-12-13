# Rentman-Ablösung Phase 1: Kunden, Orte und Lager. Arbeitsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die App importiert Steuerklassen, Ordner, Artikel, Sets, Bestände, Kunden, Orte und Ansprechpartner nur lesend aus Rentman, zeigt sie dem Entwickler-Admin schreibgeschützt unter „Projekte (Test)“, erlaubt Testdatensätze und gleicht Anzahlen und Stichproben mit Rentman ab.

**Architecture:** Neue Tabellen als `MIGRATIONS[1]` in `modules/betrieb/schema.js`. Der Import (`modules/betrieb/import/`) besteht aus Teilen (`lager`, `kontakte`), die erst alles aus Rentman holen und dann in **einer** Transaktion schreiben; Zuordnung der Felder in reinen Funktionen (`map.js`, `einteilen.js`). Neue Routen hängen am bestehenden versteckten Router (`api` in `modules/betrieb/index.js`) über je eine Datei in `modules/betrieb/routes/`; neue Seiten liegen in `modules/betrieb/web/`.

**Tech Stack:** Node/Express, better-sqlite3, node:test, Playwright (UI-Tests), Vanilla JS ohne Build.

**Spec:** `docs/superpowers/specs/2026-12-13-betrieb-phase-1-design.md` (Rahmen: `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md`, Abschnitte 5, 6.1, 6.2, 11)

## Global Constraints

- Keine Gedankenstriche (em-dash, en-dash) in Texten, Oberflächen, Commits, Pull Requests.
- Rentman nur lesen: ausschließlich `get` (in Tests `app.locals.betriebRentmanGet`, sonst `rentman.get` aus `modules/catering/rentman.js`). Der Token `RENTMAN_API` erscheint nie in Antworten, Logs oder im Browser; Fehlermeldungen nur aus festen eigenen Texten.
- Alle neuen Seiten und Routen am versteckten Router: für alle außer dem Entwickler-Admin dieselbe 404 wie für eine Adresse, die es nicht gibt; `Cache-Control: no-store`. Nichts Neues in `public/` (Test „keine öffentliche Datei verrät den Bereich“ bleibt grün). Kein Neubau der Anleitung, keine Änderung an `STATIC_CACHE`.
- Importierte Datensätze (`herkunft = 'rentman'`) sind über die API nicht änderbar: 409 `Importierte Daten sind schreibgeschützt.` Der Import fasst Datensätze mit `herkunft = 'app'` nie an.
- 3-Jahres-Regel: Privatkontakte nur mit einem Projekt (Kunde oder Ort), das vor höchstens 3 Jahren endete oder in der Zukunft liegt; jeder Status zählt. Ansprechpartner nur bei Kontakten mit solchem Projekt. Wer herausfällt, wird beim nächsten Lauf gelöscht (Privatkontakt mit Ansprechpartnern; bei Firmen nur die Ansprechpartner).
- Protokoll und Abgleich ohne Namen: nur Anzahlen und Gründe.
- Beträge in Cent (`Math.round(price * 100)`).
- Neue Server-Funktionen bekommen zuerst einen fehlschlagenden Test. Tests nur mit erfundenen Personen und Firmen.
- Arbeit auf dem Branch `betrieb-phase-1-entwurf` (bringt Entwurf und Plan mit), ein Commit je Task, nie direkt auf `main`. Veröffentlicht wird gesammelt nach einmaliger Rückfrage.

## Review Focus

1. Rentman liefert für eine Liste 0 Zeilen (Störung), obwohl die App Datensätze dieser Liste hat: Der Lauf bricht mit `Rentman hat keine Liste geliefert. Bitte später erneut versuchen.` ab, statt alles als verschwunden zu markieren oder Privatkontakte zu löschen (Test in Task 1 für Artikel, Task 3 für Kontakte).
2. Rentman bricht mitten im Lauf ab (zweite Seite wirft): Kein einziger Datensatz ändert sich, das Protokoll hat einen Fehler-Eintrag, der nächste Lauf geht wieder (Test in Task 1).
3. Projekt mit offensichtlich falschem Datum (Ende 1979, angelegt 2025): Es zählt mit dem Anlagedatum, sein Privatkunde wird übernommen (Test in Task 3).
4. Suche mit Umlauten und Großschreibung: „müller“, „MÜLLER“ und „muller“ finden „Müller“; „mueller“ muss nicht treffen (Test in Task 4).
5. Testdatensätze überleben jeden Import unverändert und zählen in keinem Abgleich mit (Test in Task 2 und Task 5).

---

### Task 1: Tabellen und Import des Lagers

**Files:**
- Modify: `modules/betrieb/schema.js` (neuer Eintrag `MIGRATIONS[1]`)
- Create: `modules/betrieb/import/fetch.js`, `modules/betrieb/import/map.js`, `modules/betrieb/import/lager.js`, `modules/betrieb/import/run.js`, `modules/betrieb/routes/import.js`
- Modify: `modules/betrieb/index.js` (Import-Zustand, Routen registrieren, `mount` gibt `importer` zurück)
- Test: `test/betrieb-import-lager.test.js` (Einheit, `new Database(':memory:')` plus `migrate`), `test/betrieb-import-api.test.js` (über `startPortal`)

**Interfaces:**
- Produces:
  - Tabellen (alle Stammtabellen mit `id INTEGER PRIMARY KEY`, `rentman_id INTEGER UNIQUE`, `herkunft TEXT NOT NULL DEFAULT 'app' CHECK (herkunft IN ('rentman','app'))`, `test INTEGER NOT NULL DEFAULT 0`, `verschwunden_am TEXT`, `pruefwert TEXT`, `importiert_am TEXT`, `geaendert_am TEXT`):
    - `bt_steuerklassen(name TEXT NOT NULL, prozent INTEGER)` (aus „19%“ wird 19, „Kein Steuersatz“ wird 0)
    - `bt_ordner(name TEXT NOT NULL, parent_id INTEGER REFERENCES bt_ordner(id), rang INTEGER, liste TEXT)` (`liste` = Rentman `itemtype`)
    - `bt_artikel(name TEXT NOT NULL, code TEXT, ist_set INTEGER NOT NULL DEFAULT 0, rentman_art TEXT, art TEXT, ordner_id INTEGER REFERENCES bt_ordner(id), preis_cent INTEGER, einheit TEXT, steuerklasse_id INTEGER REFERENCES bt_steuerklassen(id), bemerkung TEXT, menge INTEGER, archiviert INTEGER NOT NULL DEFAULT 0, suchtext TEXT)`; `art` nur bei App-Testartikeln gesetzt, sonst NULL (berechnet in Task 2)
    - `bt_set_inhalt(id INTEGER PRIMARY KEY, rentman_id INTEGER UNIQUE, set_id INTEGER NOT NULL REFERENCES bt_artikel(id) ON DELETE CASCADE, artikel_id INTEGER NOT NULL REFERENCES bt_artikel(id) ON DELETE CASCADE, menge REAL NOT NULL, rang INTEGER)`
    - `bt_kontakte` und `bt_ansprechpartner` (Spalten siehe Task 3, schon hier anlegen, damit es eine Migration bleibt)
    - `bt_art_regeln(ziel TEXT NOT NULL CHECK (ziel IN ('ordner','artikel')), ziel_id INTEGER NOT NULL, art TEXT NOT NULL CHECK (art IN ('verbrauch','leistung')), PRIMARY KEY (ziel, ziel_id))`
    - `bt_import_laeufe(id INTEGER PRIMARY KEY, begonnen_am TEXT NOT NULL, beendet_am TEXT, ergebnis TEXT NOT NULL, fehler TEXT, zahlen TEXT)` (`ergebnis` `ok` oder `fehler`, `zahlen` JSON)
  - `fetchAll(get, path, fields, { pause = 200 } = {}) -> Promise<object[]>` in `import/fetch.js`: Seiten zu 300 mit `limit`, `offset`, `fields`; dazwischen `pause` ms.
  - `class ImportError extends Error` in `import/fetch.js` mit den festen Texten `ABGELEHNT = 'Rentman hat den Zugang abgelehnt.'`, `AUSFALL = 'Rentman antwortet gerade nicht. Bitte später erneut versuchen.'`, `LEER = 'Rentman hat keine Liste geliefert. Bitte später erneut versuchen.'`; `toImportError(err) -> ImportError` (Status 401/403 → ABGELEHNT, sonst AUSFALL).
  - In `import/map.js`: `idOf(ref) -> number|null`, `normSuche(text) -> string` (klein, `ä→a ö→o ü→u ß→ss`, andere Akzente entfernt, Leerraum zusammengefasst), `pruefwert(obj) -> string` (sha1 über `JSON.stringify` mit sortierten Schlüsseln), `mapSteuerklasse(row)`, `mapOrdner(row)`, `mapArtikel(row, mengeJeArtikel)`, `mapSetInhalt(row)`.
  - Ein Import-Teil ist `{ name, holen(get, opts) -> Promise<data>, schreiben(db, data, ctx) -> zahlen }`. `import/lager.js` exportiert `lager` (Name `'lager'`).
  - `runImport({ db, get, teile, jetzt = () => new Date(), pause, onProgress }) -> Promise<{ id, ergebnis, zahlen, fehler }>` in `import/run.js`: holt alle Teile nacheinander, schreibt dann alle in einer Transaktion, legt immer eine Zeile in `bt_import_laeufe` an (auch bei Fehler).
  - `zahlen` je Liste: `{ rentman, neu, geaendert, unveraendert, verschwunden, wieder, geloescht, nicht_uebernommen: { <grund>: n } }`. Listen von `lager`: `steuerklassen`, `ordner`, `artikel`, `set_inhalt`.
  - Routen: `POST /api/betrieb/import` (202 `{ laeuft: true }`, 409 `Der Import läuft schon.`, 503 `Rentman ist nicht eingerichtet.`), `GET /api/betrieb/import` → `{ laeuft, stand, fehler, laeufe: [die letzten 20, neueste zuerst, mit zahlen als Objekt] }`.
  - `mount` gibt `{ sender, importer }` zurück; `importer.starten() -> boolean` startet einen Lauf, wenn keiner läuft (gemeinsame Sperre mit der Route).

Rentman-Felder (aus dem Bericht der Bestandsaufnahme): `/taxclasses` `id,name`; `/folders` `id,name,parent,order,itemtype`; `/equipment` `id,name,code,folder,type,rental_sales,price,unit,taxclass,external_remark,in_archive`; `/equipmentsetscontent` `id,parent_equipment,equipment,quantity,order`; `/stockmovements` `id,equipment,amount`. Menge = Summe `amount` je Artikel, nur bei `rental_sales === 'Rental'`, sonst NULL. `ist_set` = `type === 'set'`.

- [ ] **Step 1: Failing tests schreiben**

`test/betrieb-import-lager.test.js` mit einem Fake-`get`, das erfundene Zeilen je Pfad seitenweise liefert und Aufrufe mitschreibt:
- `erster Lauf legt Steuerklassen, Ordner, Artikel und Sets an`: 3 Steuerklassen mit `prozent` 19, 7, 0; ein Mietartikel mit Lagerbewegungen +10 und -2 hat `menge` 8; ein Verkaufsartikel hat `menge` NULL; `preis_cent` aus `price: 12.5` ist 1250; Set-Inhalt verweist auf lokale IDs; `zahlen.artikel.neu` = Anzahl Artikel; alle mit `herkunft = 'rentman'`.
- `gleicher Stand ändert nichts`: zweiter Lauf → `geaendert` 0, `neu` 0, `unveraendert` = Anzahl; `geaendert_am` unverändert.
- `geänderter Preis wird übernommen, verschwundener Artikel markiert, wiederkehrender entmarkiert`.
- `Testartikel bleibt unberührt`: Zeile mit `herkunft='app', test=1` vorher anlegen, nach zwei Läufen identisch.
- `Abbruch auf Seite 2 ändert nichts`: `get` wirft beim zweiten `/equipment`-Aufruf `{ status: 500 }` → `runImport` liefert `ergebnis 'fehler'`, `fehler` = AUSFALL, Tabellen unverändert, Protokollzeile vorhanden.
- `leere Liste trotz vorhandener Artikel bricht ab` (Review Focus 1): `/equipment` liefert `[]` nach einem erfolgreichen Lauf → `fehler` = LEER, kein Artikel bekommt `verschwunden_am`.
- `nur GET mit fields`: jeder Aufruf hat `params.fields`, `limit` 300.

`test/betrieb-import-api.test.js` (Muster wie `test/betrieb-api.test.js`, `PORTAL_ENTWICKLER='entwickler'`):
- `Import ist für alle anderen unsichtbar`: `assertInvisible` für anon, Mitarbeiter, Büro-Admin auf `GET` und `POST /api/betrieb/import`.
- `Import läuft im Hintergrund und schreibt das Protokoll`: mit `app.locals.betriebRentmanGet` und gesetztem `RENTMAN_API` → 202, danach (warten bis `laeuft` false) `laeufe[0].ergebnis === 'ok'`.
- `zweiter Start während des Laufs bekommt 409`.
- `ohne RENTMAN_API 503`.
- `Fehlermeldung verrät nichts`: `get` wirft `new Error('https://api.rentman.net geheim-token')` → `fehler` = AUSFALL, Antworttext enthält weder `rentman.net` noch `geheim-token`.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl**

Run: `node --test test/betrieb-import-lager.test.js test/betrieb-import-api.test.js`
Expected: FAIL (`Cannot find module '../modules/betrieb/import/run'` bzw. 404)

- [ ] **Step 3: Umsetzen** (Migration, `fetch.js`, `map.js`, `lager.js`, `run.js`, `routes/import.js`, Anbindung in `index.js`)

Schreiben je Liste: vorhandene Rentman-Zeilen per `rentman_id` laden; neu → INSERT; Prüfwert gleich → unverändert (bei `verschwunden_am` gesetzt: zurücksetzen, zählt als `wieder`); sonst UPDATE mit `geaendert_am`; nicht mehr geliefert und noch nicht markiert → `verschwunden_am = jetzt`. Ordner zuerst ohne `parent_id`, dann `parent_id` in einem zweiten Durchgang setzen. Set-Inhalt: für Rentman-Sets vollständig ersetzen; Inhalt, dessen Artikel fehlt, zählt unter `nicht_uebernommen['Artikel fehlt']`. Leere-Liste-Prüfung je Liste vor dem Schreiben. `console.error` nur mit dem festen Text. Der Zustand (`laeuft`, `stand`, `fehler`) liegt wie bei der Bestandsaufnahme im Speicher von `mount`.

- [ ] **Step 4: Tests laufen lassen**

Run: `node --test test/betrieb-import-lager.test.js test/betrieb-import-api.test.js test/betrieb-api.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/betrieb test/betrieb-import-lager.test.js test/betrieb-import-api.test.js
git commit -m "Rentman-Ablösung Phase 1: Tabellen und Import des Lagers"
```

---

### Task 2: Lager ansehen, Art einstellen, Testartikel

**Files:**
- Create: `modules/betrieb/lager.js`, `modules/betrieb/routes/lager.js`, `modules/betrieb/web/common.js`, `modules/betrieb/web/lager.html`, `modules/betrieb/web/lager.js`
- Modify: `modules/betrieb/web/index.html` (Abschnitt „Bereiche“ mit Links zu Lager, Kunden, Orte, Import und Abgleich), `modules/betrieb/web/betrieb.js` (nutzt `common.js` für `api` und `esc`), `modules/betrieb/web/betrieb.css`, `modules/betrieb/index.js`
- Test: `test/betrieb-lager-api.test.js`, `test/betrieb-lager-ui.test.js`

**Interfaces:**
- Consumes: Tabellen aus Task 1, `normSuche`, `pruefwert`.
- Produces in `lager.js`:
  - `artOf(db, artikelRow) -> { art: 'miete'|'verbrauch'|'leistung', quelle: 'miete'|'artikel'|'ordner'|'grundregel'|'test' }`: Testartikel → eigenes `art`, `quelle 'test'`; `rentman_art === 'Rental'` → `miete`; Regel am Artikel; sonst Regel am nächsten Ordner nach oben (Untergruppen erben); sonst `verbrauch` mit `quelle 'grundregel'`.
  - `listOrdner(db, liste = 'equipment')`, `listArtikel(db, { q, ordnerId, art, archiv })`, `getArtikel(db, id)`, `artPruefen(db)`, `setArtRegel(db, { ziel, id, art })`, `createTestArtikel(db, body)`, `updateTestArtikel(db, id, body)`, `deleteTestArtikel(db, id)`.
- Routen (alle am versteckten Router):
  - `GET /api/betrieb/lager/ordner` → `[{ id, name, parentId, regel, art, anzahl }]`
  - `GET /api/betrieb/artikel?q=&ordner=&art=&archiv=1` → `{ gesamt, artikel: [{ id, name, istSet, art, artQuelle, preisCent, einheit, steuer, menge, herkunft, test, verschwunden, archiviert }] }`, höchstens 300, sortiert nach Name; archivierte und verschwundene nur mit `archiv=1`.
  - `GET /api/betrieb/artikel/:id` → alle Felder, bei Sets `inhalt: [{ artikelId, name, menge }]` in Rangfolge, `rentmanUrl` (siehe unten) oder `null`.
  - `PUT /api/betrieb/art-regeln` `{ ziel: 'ordner'|'artikel', id, art: 'verbrauch'|'leistung'|null }` (`null` löscht die Regel; Mietartikel → 400 `Mietmaterial ist immer Mietmaterial.`).
  - `GET /api/betrieb/art-pruefen` → Verkaufsartikel mit `artQuelle 'grundregel'`.
  - `POST /api/betrieb/artikel`, `PUT /api/betrieb/artikel/:id`, `DELETE /api/betrieb/artikel/:id` nur für Testartikel. Eingaben: `name` Pflicht (1 bis 200 Zeichen), `art` in `miete|verbrauch|leistung`, `preisCent` ganze Zahl ab 0, `menge` ganze Zahl ab 0 nur bei `miete` (sonst NULL), `einheit` bis 40 Zeichen, `ordnerId` und `steuerklasseId` vorhanden oder NULL. Fehler 400 mit deutschem Text. Importierter Datensatz → 409 `Importierte Daten sind schreibgeschützt.`
- `rentmanUrl`: nur wenn die Umgebungsvariable `RENTMAN_WEB_URL` gesetzt ist (Adresse des eigenen Rentman-Kontos, kein Geheimnis): `${RENTMAN_WEB_URL}/#/equipment/${rentman_id}`; sonst `null`. Kontakte in Task 4 entsprechend `#/contacts/${rentman_id}`.
- Seite `lager.html`: Kopfzeile wie `index.html` mit „‹ Projekte (Test)“; links Ordnerbaum (aufklappbar, je Ordner Auswahl Verbrauch/Leistung/geerbt), rechts Suche und Artikelliste mit Linien (`.row-list`); Klick öffnet Details; Schild „Test“ bei Testdatensätzen; „Testartikel anlegen“ öffnet ein Formular; importierte Artikel ohne Bearbeiten-Knöpfe; Abschnitt „Art prüfen“ mit Anzahl. Am Handy (390 px) einspaltig.

- [ ] **Step 1: Failing tests schreiben**

`test/betrieb-lager-api.test.js` (Lauf mit Fake-`get` wie in Task 1 vorbereiten):
- `Lager ist für alle anderen unsichtbar` (`assertInvisible` auf allen neuen Routen für anon, Mitarbeiter, Büro-Admin).
- `Art: Miete fest, Regel am Ordner erbt nach unten, Regel am Artikel gewinnt, sonst Grundregel`.
- `Art prüfen listet nur Verkaufsartikel nach Grundregel`.
- `Testartikel anlegen, ändern, löschen`; Menge bei Verbrauch wird NULL.
- `importierter Artikel ist schreibgeschützt` (PUT und DELETE → 409, Text wie oben).
- `Testartikel überlebt den nächsten Import` (Review Focus 5).
- `Suche über normSuche findet Umlaute` (Artikel „Glühwein“ mit `q=gluhwein` und `q=GLÜH`).
- `rentmanUrl nur mit RENTMAN_WEB_URL`.

`test/betrieb-lager-ui.test.js` (Muster `test/betrieb-ui.test.js`): Entwickler öffnet `/betrieb/lager.html` bei 390 und 1280 px, sieht Ordner und Artikel, öffnet ein Set und sieht den Inhalt, legt einen Testartikel an (erscheint mit „Test“), keine `pageerror`; der Büro-Admin bekommt für `/betrieb/lager.html` 404.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl**

Run: `node --test test/betrieb-lager-api.test.js test/betrieb-lager-ui.test.js`
Expected: FAIL (404 auf den neuen Routen)

- [ ] **Step 3: Umsetzen** (`lager.js`, `routes/lager.js`, Seiten, `common.js` aus `betrieb.js` herauslösen)

- [ ] **Step 4: Tests laufen lassen**

Run: `node --test test/betrieb-lager-api.test.js test/betrieb-lager-ui.test.js test/betrieb-ui.test.js test/betrieb-api.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/betrieb test/betrieb-lager-api.test.js test/betrieb-lager-ui.test.js
git commit -m "Rentman-Ablösung Phase 1: Lager ansehen, Art einstellen, Testartikel"
```

---

### Task 3: Import der Kontakte mit Einteilung in Kunden und Orte

**Files:**
- Create: `modules/betrieb/import/einteilen.js`, `modules/betrieb/import/kontakte.js`
- Modify: `modules/betrieb/import/map.js` (`mapKontakt`, `mapAnsprechpartner`), `modules/betrieb/index.js` (Teil `kontakte` nach `lager` registrieren), `modules/anfragen/create.js` (exportiert zusätzlich `KUNDEN_ORDNER`, `ORTE_ORDNER`)
- Test: `test/betrieb-import-kontakte.test.js`

**Interfaces:**
- Consumes: `runImport`, `fetchAll`, `pruefwert`, `normSuche`, `idOf`, Tabelle `bt_ordner` (Teil `lager` läuft vorher).
- Spalten (in `MIGRATIONS[1]` aus Task 1 schon angelegt, plus Stammspalten):
  - `bt_kontakte(art TEXT NOT NULL CHECK (art IN ('firma','privat')), name TEXT NOT NULL, vorname TEXT, nachname TEXT, strasse TEXT, hausnummer TEXT, plz TEXT, ort TEXT, land TEXT, re_strasse TEXT, re_hausnummer TEXT, re_plz TEXT, re_ort TEXT, re_land TEXT, email TEXT, telefon TEXT, ust_id TEXT, leitweg_id TEXT, zahlungsziel_tage INTEGER, ordner_id INTEGER REFERENCES bt_ordner(id), ist_kunde INTEGER NOT NULL DEFAULT 0, ist_ort INTEGER NOT NULL DEFAULT 0, code TEXT, suchtext TEXT)`
  - `bt_ansprechpartner(kontakt_id INTEGER NOT NULL REFERENCES bt_kontakte(id) ON DELETE CASCADE, vorname TEXT, nachname TEXT, funktion TEXT, email TEXT, telefon TEXT, handy TEXT)`
- Rentman-Felder: `/contacts` `id,type,displayname,name,firstname,surname,code,folder,visit_street,visit_number,visit_postalcode,visit_city,country,mailing_street,mailing_number,mailing_postalcode,mailing_city,mailing_country,invoice_street,invoice_number,invoice_postalcode,invoice_city,invoice_country,email_1,phone_1,VAT_code`; `/contactpersons` `id,contact,firstname,lastname,function,email,phone,mobilephone`; `/projects` `id,customer,location,planperiod_end,created`. Projekte werden nicht gespeichert.
- `mapKontakt(row)`: `art` aus `type` (`company` → `firma`, sonst `privat`); `name` = `displayname`, ersatzweise `name` bzw. Vor- und Nachname; Anschrift aus `visit_*`, wenn Straße oder Ort gefüllt, sonst aus `mailing_*` (Land dann `mailing_country`, sonst `country`); Rechnungsanschrift aus `invoice_*`; `email` = `email_1`, `telefon` = `phone_1`, `ust_id` = `VAT_code`; `leitweg_id` und `zahlungsziel_tage` bleiben NULL.
- `einteilen(kontakte, projekte, { jetzt, ortsOrdnerId }) -> Map<rentmanId, { uebernehmen, istKunde, istOrt, mitPersonen, grund }>` in `einteilen.js`:
  ```
  grenze = jetzt minus 3 Kalenderjahre
  datum(p) = planperiod_end; fehlt es oder liegt es vor created, dann created
  aktuell(p) = datum(p) >= grenze
  istKunde = Kontakt ist customer eines Projekts; istOrt = location eines Projekts
  ohne Projekt: istOrt, wenn folder == ortsOrdnerId, sonst istKunde
  aktuellerKontakt = customer oder location eines aktuellen Projekts
  privat und nicht aktuell -> uebernehmen false, grund 'privat, ohne Projekt in 3 Jahren'
  mitPersonen = aktuellerKontakt
  ```
  `ortsOrdnerId` = `idOf(ORTE_ORDNER)` aus `modules/anfragen/create.js`.
- Teil `kontakte` schreibt die Listen `kontakte` und `ansprechpartner`. Nicht übernommene Privatkontakte, die schon in der App sind, werden gelöscht (`geloescht`, Ansprechpartner per CASCADE). Ansprechpartner von Kontakten ohne `mitPersonen` werden gelöscht bzw. nicht angelegt (`nicht_uebernommen['Firma ohne Projekt in 3 Jahren']` bzw. `['Kontakt nicht übernommen']`). Verschwundene Kontakte (nicht mehr in Rentman) werden markiert, nicht gelöscht. Leere Liste `/contacts` bei vorhandenen Kontakten → LEER (Review Focus 1); dann wird auch nichts gelöscht.

- [ ] **Step 1: Failing tests schreiben** (`test/betrieb-import-kontakte.test.js`, Einheit mit `:memory:`, `jetzt` fest `2026-12-13T12:00:00Z`)
- `einteilen`: Firma als Kunde, Hotel als Kunde und Ort, Privatperson mit Projektende 2024-01-10 übernommen, Privatperson mit Projektende 2023-11-30 nicht übernommen (`grund` wie oben), Privatperson mit Projekt in der Zukunft übernommen, Firma ohne Projekt im Ordner `/folders/35` ist Ort, sonst Kunde, abgesagtes Projekt zählt.
- `falsches Projektdatum zählt mit Anlagedatum` (Review Focus 3): `planperiod_end '1979-01-01'`, `created '2025-05-01'` → übernommen.
- `mapKontakt` nimmt `visit_*` vor `mailing_*` und füllt die Rechnungsanschrift.
- `Import legt Kunden, Orte und Ansprechpartner an`; Ansprechpartner einer Firma ohne aktuelles Projekt fehlen.
- `fällt ein Privatkunde aus dem Zeitraum, wird er mit Ansprechpartnern gelöscht` (zweiter Lauf mit `jetzt` ein Jahr später).
- `Ansprechpartner einer Firma, die aus dem Zeitraum fällt, werden gelöscht, die Firma bleibt`.
- `in Rentman gelöschter Kontakt wird markiert, nicht gelöscht`.
- `leere Kontaktliste löscht nichts` (Review Focus 1).
- `Testkunde bleibt unberührt`.
- `Protokoll enthält keine Namen`: `JSON.stringify(zahlen)` enthält keinen der erfundenen Namen.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl**

Run: `node --test test/betrieb-import-kontakte.test.js`
Expected: FAIL (`Cannot find module '../modules/betrieb/import/einteilen'`)

- [ ] **Step 3: Umsetzen** (`einteilen.js`, `kontakte.js`, Ergänzungen in `map.js`, Export in `create.js`, Registrierung in `index.js`)

- [ ] **Step 4: Tests laufen lassen**

Run: `node --test test/betrieb-import-kontakte.test.js test/betrieb-import-lager.test.js test/betrieb-import-api.test.js test/anfragen-create.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/betrieb modules/anfragen/create.js test/betrieb-import-kontakte.test.js
git commit -m "Rentman-Ablösung Phase 1: Import der Kunden, Orte und Ansprechpartner"
```

---

### Task 4: Kunden und Orte ansehen, Testkunde, Mögliche Doppelte

**Files:**
- Create: `modules/betrieb/kontakte.js`, `modules/betrieb/routes/kontakte.js`, `modules/betrieb/web/kontakte.html`, `modules/betrieb/web/kontakte.js`
- Modify: `modules/betrieb/index.js`, `modules/betrieb/web/betrieb.css`
- Test: `test/betrieb-kontakte-api.test.js`, `test/betrieb-kontakte-ui.test.js`

**Interfaces:**
- Consumes: Tabellen aus Task 1 und 3, `normSuche`, `common.js`.
- Produces in `kontakte.js`: `listKontakte(db, { liste, q, filter })`, `getKontakt(db, id)`, `doppelte(db)`, `createTestKontakt(db, body)`, `updateTestKontakt(db, id, body)`, `deleteTestKontakt(db, id)`.
- Routen:
  - `GET /api/betrieb/kontakte?liste=kunden|orte&q=&filter=firma|privat|test` → `{ gesamt, kontakte: [{ id, name, art, plz, ort, personen, herkunft, test, verschwunden }] }`, höchstens 300, nach Name; `liste` Pflicht (sonst 400). Die Liste „orte“ liefert keine Zahlungsfelder.
  - `GET /api/betrieb/kontakte/:id` → alle Felder, `istKunde`, `istOrt`, `ansprechpartner: [...]`, `ordner` (Name), `rentmanUrl` (`#/contacts/<rentman_id>`, nur mit `RENTMAN_WEB_URL`). Rechnungsanschrift nur, wenn sie sich von der Anschrift unterscheidet (`rechnungsanschrift: null` sonst).
  - `POST/PUT/DELETE /api/betrieb/kontakte(/:id)` nur Testdaten: `name` Pflicht (1 bis 200), `art` `firma|privat`, `istKunde`/`istOrt` boolesch, mindestens eins wahr (sonst 400 `Kunde, Ort oder beides auswählen.`), Anschriftfelder je bis 200 Zeichen, `email` mit `@` oder leer. Importiert → 409 wie in Task 2.
  - `GET /api/betrieb/doppelte` → `[{ grund: 'Name'|'E-Mail'|'USt-IdNr.', kontakte: [{ id, name }] }]`: nur Kunden, nicht verschwunden, Gleichheit über `normSuche` (Name ohne Satzzeichen), E-Mail klein, USt-IdNr. ohne Leerzeichen.
- Seite `kontakte.html?liste=kunden|orte`: Überschrift „Kunden“ bzw. „Orte“, Suche, Filter (alle, Firmen, Privat, Test), Liste wie in Abschnitt 5 des Entwurfs; Details mit Ansprechpartnern, Hinweis „Kunde“, „Ort“ oder beides, Link „In Rentman öffnen“ (falls vorhanden); „Testkunde anlegen“ bzw. „Testort anlegen“; unter Kunden der Abschnitt „Mögliche Doppelte“ mit Hinweis „In Rentman zusammenführen, der nächste Import übernimmt das.“

- [ ] **Step 1: Failing tests schreiben**

`test/betrieb-kontakte-api.test.js`:
- `Kunden und Orte sind für alle anderen unsichtbar` (alle neuen Routen).
- `Hotel steht in beiden Listen`, `Ort ohne Zahlungsfelder`.
- `Suche findet Müller als müller, Müller und muller` (Review Focus 4), auch über PLZ und E-Mail.
- `Filter test zeigt nur Testdaten`.
- `Testkunde anlegen, ändern, löschen`; ohne Kunde und Ort → 400 mit Text oben.
- `importierter Kunde ist schreibgeschützt`.
- `Mögliche Doppelte findet gleiche E-Mail mit anderer Großschreibung und gleiche USt-IdNr. mit Leerzeichen`.
- `Rechnungsanschrift nur, wenn abweichend`.

`test/betrieb-kontakte-ui.test.js`: Entwickler öffnet Kunden und Orte bei 390 und 1280 px, sucht, öffnet Details mit Ansprechpartnern, legt einen Testkunden an, keine `pageerror`; Büro-Admin bekommt 404.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl**

Run: `node --test test/betrieb-kontakte-api.test.js test/betrieb-kontakte-ui.test.js`
Expected: FAIL (404 auf den neuen Routen)

- [ ] **Step 3: Umsetzen**

- [ ] **Step 4: Tests laufen lassen**

Run: `node --test test/betrieb-kontakte-api.test.js test/betrieb-kontakte-ui.test.js test/betrieb-api.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add modules/betrieb test/betrieb-kontakte-api.test.js test/betrieb-kontakte-ui.test.js
git commit -m "Rentman-Ablösung Phase 1: Kunden und Orte ansehen, Testkunde, Mögliche Doppelte"
```

---

### Task 5: Abgleich, Stichprobe, Testprotokoll, nächtlicher Lauf, Doku

**Files:**
- Create: `modules/betrieb/abgleich.js`, `modules/betrieb/routes/abgleich.js`, `modules/betrieb/import/nachts.js`, `modules/betrieb/web/abgleich.html`, `modules/betrieb/web/abgleich.js`
- Modify: `modules/betrieb/index.js`, `server.js` (Rückgabe von `betrieb.mount` merken; im Hauptblock bei `RENTMAN_API` `importer.nachts()` starten), `README.md`, `CLAUDE.md` (Absatz Rentman-Ablösung), `docs/superpowers/specs/2026-12-13-rentman-abloesung-design.md` (Abschnitt 7: Phase 1 gebaut, Testprotokoll offen)
- Test: `test/betrieb-abgleich.test.js`, `test/betrieb-abgleich-ui.test.js`

**Interfaces:**
- Consumes: `bt_import_laeufe.zahlen` des letzten erfolgreichen Laufs, Stammtabellen, `get`, die `map*`-Funktionen.
- Produces:
  - `abgleich(db) -> { lauf: { id, beendetAm } | null, listen: [{ liste, rentman, app, nichtUebernommen, differenz, erklaert }] }`: `app` = Zeilen mit `herkunft='rentman'` und ohne `verschwunden_am`; `differenz = rentman - summe(nichtUebernommen) - app`; `erklaert = differenz === 0`. Testdaten zählen nie (Review Focus 5). Listen: steuerklassen, ordner, artikel, set_inhalt, kontakte, ansprechpartner.
  - `stichprobe(db, get, { anzahl = 10, zufall = Math.random }) -> Promise<[{ liste, geprueft, unterschiede: [{ id, name, feld, app, rentman }] }]>`: je Liste `kontakte`, `ansprechpartner`, `artikel` zufällige Rentman-Datensätze aus der App; je Datensatz `get('/contacts/<id>')` usw., Antwort `data` mit derselben `map*`-Funktion abbilden und Feld für Feld vergleichen. Nicht mehr in Rentman (404) → Unterschied mit `feld: 'vorhanden'`. Fehler wie im Import über `toImportError`.
  - `TESTPROTOKOLL_1 = [{ key, text }]` mit den Punkten aus Abschnitt 6 des Entwurfs: `import_knopf` „Import auf Knopfdruck läuft“, `zweiter_lauf` „Zweiter Lauf ändert nichts“, `anzahlen` „Anzahlen erklärt“, `stichproben` „Stichproben ohne Unterschied“, `hand_kunden` „Zehn bekannte Kunden von Hand mit Rentman verglichen“, `hand_artikel` „Zehn bekannte Artikel von Hand mit Rentman verglichen“, `testdaten` „Testkunde und Testartikel angelegt, geändert, gelöscht“, `unsichtbar` „Mit Büro-Admin und Test-Mitarbeiterkonto geprüft: nichts zu sehen“. Gespeichert in `bt_meta` unter `testprotokoll_1` als `{ key: 'YYYY-MM-DD' }`.
  - Routen: `GET /api/betrieb/abgleich`, `POST /api/betrieb/abgleich/stichprobe` (503 ohne Rentman, 409 während eines Imports), `GET /api/betrieb/testprotokoll/1` → `{ punkte: [{ key, text, erledigtAm }], vollstaendig }`, `PUT /api/betrieb/testprotokoll/1` `{ key, erledigt: boolean }` (unbekannter `key` → 400).
  - `istFaellig(letzterBeginnIso, jetzt) -> boolean` in `import/nachts.js`: wahr, wenn es in Europe/Berlin zwischen 3:00 und 5:59 Uhr ist und der letzte Lauf nicht an diesem Berliner Tag ab 3:00 Uhr begann. `importer.nachts()` prüft alle 10 Minuten (`setInterval(...).unref()`) und ruft `importer.starten()`.
- Seite `abgleich.html` (Link aus `index.html` „Import und Abgleich“): Knopf „Jetzt importieren“ mit Stand und Fehler, letzter Lauf mit Zahlen je Liste, Tabelle Abgleich mit Statusschild (`erklaert` grün „erklärt“, sonst rot „ungeklärt“, nie Farbe allein), Knopf „Stichprobe prüfen“ mit Ergebnis, Testprotokoll als Checkliste mit Datum.

- [ ] **Step 1: Failing tests schreiben**

`test/betrieb-abgleich.test.js`:
- `alle neuen Routen sind für alle anderen unsichtbar`.
- `Abgleich nach einem Lauf ist erklärt`: Fake mit 2 nicht übernommenen Privatkontakten → `kontakte.differenz` 0, `erklaert` true.
- `Testdaten zählen im Abgleich nicht` (Testkunde und Testartikel anlegen, Zahlen unverändert).
- `Abgleich ohne Lauf`: `lauf` null, leere `listen`.
- `Stichprobe findet einen geänderten Preis` (Fake liefert für einen Artikel einen anderen `price`) und meldet einen in Rentman gelöschten Kontakt als `feld 'vorhanden'`; Stichprobe ruft nur GET.
- `Testprotokoll speichern und zurücknehmen`, unbekannter Punkt → 400, `vollstaendig` erst bei allen acht.
- `istFaellig`: 3:10 Uhr Berlin ohne Lauf heute → true; 3:10 Uhr mit Lauf um 3:00 Uhr heute → false; 2:50 Uhr → false; 6:00 Uhr → false; Sommerzeit (`2026-07-01T01:10:00Z` ist 3:10 Uhr) → true.

`test/betrieb-abgleich-ui.test.js`: Entwickler startet den Import (Fake), sieht nach Abschluss die Tabelle mit „erklärt“, hakt einen Punkt des Testprotokolls ab, Seite neu laden zeigt das Datum; 390 und 1280 px ohne `pageerror`.

- [ ] **Step 2: Tests laufen lassen, sie schlagen fehl**

Run: `node --test test/betrieb-abgleich.test.js test/betrieb-abgleich-ui.test.js`
Expected: FAIL

- [ ] **Step 3: Umsetzen** (dazu Doku: README-Abschnitt „Rentman-Ablösung“ mit Import, Abgleich und der optionalen Variable `RENTMAN_WEB_URL`; CLAUDE.md-Absatz um Phase 1 ergänzen: Tabellen, Import-Teile, 3-Jahres-Regel, Schreibschutz, neue Seiten)

- [ ] **Step 4: Volle Testreihe**

Run: `npm test > /tmp/claude-0/s/509297034888/scratchpad/portal-test.log 2>&1; grep -E "^# (tests|pass|fail|skipped)" /tmp/claude-0/s/509297034888/scratchpad/portal-test.log`
Expected: `# fail 0`

Dazu: `grep -rnP "\x{2014}|\x{2013}" modules/betrieb docs/superpowers README.md CLAUDE.md` liefert nichts Neues.

- [ ] **Step 5: Commit**

```bash
git add modules/betrieb server.js README.md CLAUDE.md docs/superpowers test/betrieb-abgleich.test.js test/betrieb-abgleich-ui.test.js
git commit -m "Rentman-Ablösung Phase 1: Abgleich, Stichprobe, Testprotokoll, nächtlicher Import"
```
