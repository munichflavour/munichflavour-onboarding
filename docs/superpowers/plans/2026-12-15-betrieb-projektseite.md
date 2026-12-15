# Projektseite neu ordnen: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Projektseite unter „Projekte (Test)“ mit Kopf samt „Angelegt von“, „Was fehlt noch“, Kunde und Ort mit Karte, Leistungen mit Stückpreis und „Was eingepackt wird“, „Menge fehlt“ und Verlauf.

**Architecture:** Verlauf als Tabelle `bt_projekt_verlauf`, geschrieben in den Änderungsfunktionen von `modules/betrieb/projekte.js` (bekommen `wer = { id, name }`). „Was fehlt noch“ rechnet `offenePunkte(p, belegung)` auf dem Server, die Route hängt es an. Die Seite `projekt.js` zeigt nur an.

**Tech Stack:** Express, better-sqlite3, Vanilla-JS, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-betrieb-projektseite-design.md`

## Global Constraints

- Keine Gedankenstriche in Texten, Oberfläche, Commits.
- Alles hinter dem versteckten Router; nichts in `public/`.
- Verlauf ohne Preise; importierte Projekte schreibgeschützt; Import schreibt keinen Verlauf.
- Statusschilder nur über `chip(kind, text)`: gold `todo`, rot `open`; nie Farbe allein.
- Nur erfundene Daten in Tests.

## Review Focus

- Kopie eines Testprojekts: Verlauf der Kopie beginnt neu mit „Als Kopie von Nr. … angelegt“, der Verlauf des Originals wird nicht kopiert.
- Speichern ohne Änderung erzeugt keinen Verlaufseintrag.
- Gelöschtes Testprojekt hinterlässt keine Verlaufszeilen.
- Konto ohne `full_name` (oder gelöscht): Verlauf zeigt den beim Speichern festgehaltenen Namen.
- Set mit Menge 0: „Menge fehlt“ nur am Set, nicht an jeder Zutat.

---

### Task 1: Verlauf und Zumietungsfelder (Server)

**Files:** Modify `modules/betrieb/schema.js`, `modules/betrieb/projekte.js`, `modules/betrieb/routes/projekte.js`; Test `test/betrieb-projekte-api.test.js`

**Interfaces:**
- Produces: `MIGRATIONS[3]` (Tabelle `bt_projekt_verlauf (id, projekt_id, wann, user_id, wer, text)`, Spalten `bt_projekt_material.zugemietet`, `.lieferant`).
- Produces: alle Änderungsfunktionen bekommen als letztes Argument `wer = { id, name }`; `getProjekt` liefert zusätzlich `verlauf: [{ wann, wer, text }]` (neueste zuerst), `angelegt: { wer, wann } | null`, `importiertAm`.
- Texte: „Testprojekt angelegt“, „Als Kopie von Nr. <nummer> angelegt“ (ohne Nummer: „Als Kopie von „<name>“ angelegt“), „<Feld>: <alt> → <neu>“ (leer = „leer“; Hinweise nur „Hinweise geändert“; Zeiten in Münchner Zeit „TT.MM.JJJJ HH:MM“), „Gruppe „X“ hinzugefügt“, „Gruppe „X“ in „Y“ umbenannt“, „Gruppe „X“ gelöscht“, „<Artikel> hinzugefügt (Menge N)“, „Menge <Artikel>: A → B“, „<Artikel> entfernt“.

- [ ] Test `Verlauf: anlegen, ändern, Material, Kopie, Löschen`: Testprojekt anlegen → `verlauf[0].text === 'Testprojekt angelegt'`, `wer === 'Entwickler Konto'`, `angelegt.wer === 'Entwickler Konto'`; Name ändern → Eintrag `Name: Alt → Neu`; gleiches PUT nochmals → kein neuer Eintrag; Gruppe + Artikel + Menge + Entfernen → je ein Eintrag; Kopie → Kopie hat genau 1 Eintrag beginnend „Als Kopie“; Löschen → `SELECT COUNT(*) FROM bt_projekt_verlauf WHERE projekt_id = ?` ist 0; importiertes Projekt: `verlauf` leer, `angelegt` null, `importiertAm` gesetzt.
- [ ] Rot laufen lassen: `node --test test/betrieb-projekte-api.test.js`.
- [ ] Umsetzen; Route übergibt `wer` aus `req.session.userId` und `users.full_name` (fehlt der Name: Benutzername).
- [ ] Grün, Commit.

### Task 2: Was fehlt noch, Preise, Menge fehlt (Server)

**Files:** Modify `modules/betrieb/projekte.js`, `modules/betrieb/routes/projekte.js`; Test `test/betrieb-projekte-api.test.js`

**Interfaces:**
- Produces: `offenePunkte(p, belegung) -> [{ stufe: 'open'|'todo', text }]` (exportiert); Route setzt `p.offen`.
- Produces: Positionen tragen `preisCent` (nur oberste Positionen, sonst null) und `mengeFehlt` (Menge 0 und Eltern nicht 0).
- Texte: „Kunde fehlt“, „Ort fehlt“, „Zeitplan unvollständig“, „Kein Material“, „N Positionen ohne Menge“ (1: „1 Position ohne Menge“), „N Artikel knapp“, „N Artikel überbucht“ (rot); Reihenfolge: überbucht zuerst, dann die übrigen.

- [ ] Test `Was fehlt noch und Menge fehlt`: Testprojekt ohne Kunde, Ort, Material → `offen` enthält „Kunde fehlt“, „Ort fehlt“, „Kein Material“; Set mit Menge … (Set-Kind mit Menge 0 über direktes UPDATE) → Kind `mengeFehlt === true`; Set selbst auf 0 → nur Set `mengeFehlt`, Kinder false; importiertes Projekt: oberste Position hat `preisCent` aus dem Import, Kinder `preisCent === null`.
- [ ] Rot, umsetzen, grün, Commit.

### Task 3: Seite

**Files:** Modify `modules/betrieb/web/projekt.html`, `modules/betrieb/web/projekt.js`, `modules/betrieb/web/betrieb.css`; Test `test/betrieb-projekte-ui.test.js`

**Interfaces:** Consumes `offen`, `verlauf`, `angelegt`, `importiertAm`, `preisCent`, `mengeFehlt`.

- Reihenfolge: Kopf (`#projektKopf` mit Status-Schild, Tags; `#projektHerkunft` „Angelegt von … am …“ oder „Aus Rentman übernommen“), Aktionen, `#offen` („Was fehlt noch“, Liste der Schilder oder „Alles da“), dann zwei Spalten: links Zeitplan (`#zeitplan`), Eckdaten, Kunde und Ort (`#kundeOrt`, Maps-Link `a.bt-maps`); rechts Material. Ganz unten `<details id="verlauf">` „Verlauf (N)“.
- Set-Knopf zeigt zusätzlich „Was eingepackt wird (N)“; Preis „je 7,00 €“ als `.bt-pos-preis`; `chip('todo','Menge fehlt')`.

- [ ] Test `Projektseite: Was fehlt noch, Verlauf, Karte`: Testprojekt anlegen ohne Kunde → `#offen` enthält „Kunde fehlt“; `#projektHerkunft` enthält „Angelegt von Entwickler“; `#verlauf summary` enthält „Verlauf (1)“; importiertes „Sommerfest“: `#projektHerkunft` „Aus Rentman übernommen“, `a.bt-maps` href beginnt mit `https://www.google.com/maps/search/?api=1&query=`; kein Überlauf bei 390 px.
- [ ] Rot, umsetzen, grün; Screenshots 390 und 1280 hell und dunkel ansehen; Commit.

### Task 4: Abschluss

- [ ] CLAUDE.md (Abschnitt Phase 2a) und Konzept Abschnitt 7 ergänzen (Projektseite, Verlauf, Zumietung in 2c, Mengenlogik 2b).
- [ ] `npm test` grün, Strichprüfung 0, Commit, Push, Rückfrage zum Veröffentlichen.
