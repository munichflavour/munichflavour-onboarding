# Mitarbeiter-Startseite mit mehr Leben: Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fotokopf, goldene Karte „Als Nächstes“ und Band in umgekehrter Fläche auf der Mitarbeiter-Startseite.

**Architecture:** Statische Seite `public/employee.html` bekommt Klassen und einen Wrapper, Aussehen in `public/css/style.css`,
die Karte baut `loadEvents` in `public/js/employee.js` aus `data.week[0]`. Kein Server-Code.

**Tech Stack:** Express-Static, Vanilla JS, node:test mit Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-mitarbeiter-start-farbe-design.md`

## Global Constraints
- Keine Gedankenstriche in Texten. Farben nur über Variablen in `style.css`.
- Hell und Dunkel; Fotokopf in beiden dunkel mit weißer Schrift.
- `STATIC_CACHE` in `public/sw.js` erhöhen; Foto `/assets/start-bar.jpg` in `APP_SHELL`.
- Kein Überlauf bei 390 px.
- Anleitung `Anleitung Mitarbeiter/` mit aktualisieren (Text, Screenshots, PDF).

## Review Focus
- Nur ein Event in der Woche: Karte da, Liste darunter leer ohne Leertext „kein Event“.
- Nächstes Event ohne Ort, Team oder Getränke: Zeilen fehlen, kein „undefined“, „Route öffnen“ nur mit Anschrift.
- Nächstes Event läuft gerade oder ist ausfüllbar: Abschluss-Hinweis wie bisher an der Karte.
- Band ohne Ankündigungen: nur Kacheln, keine leere Überschrift.
- Ordner offen oder Suche aktiv: Fotokopf ausgeblendet wie bisher `#homeHead`.

---

### Task 1: Fotokopf und Band
**Files:** Modify `public/employee.html`, `public/css/style.css`, `public/sw.js`; Create `assets/start-bar.jpg`; Test `test/mitarbeiter-start-farbe-ui.test.js`
**Produces:** `#homeHead.home-hero` (Hintergrund `/assets/start-bar.jpg`), Wrapper `div.home-band` um `#announcementsSection` und die Kachel-Section.
- [ ] Test: `#homeHead` hat Klasse `home-hero`, `background-image` enthält `start-bar.jpg`, Farbe von `#helloLine` ist `rgb(255, 255, 255)` in Hell und Dunkel; `.home-band` enthält `#announcementsSection` und `#quickTiles`; Hintergrund des Bands ist im Dunkeln `rgb(242, 241, 238)`, im Hellen `rgb(13, 13, 13)`; `/assets/start-bar.jpg` liefert 200; kein Überlauf bei 390 px. Läuft rot.
- [ ] Umsetzen (Werte wie Vorschau: Handy min-height 470 px, Verlauf unten; ab 1100 px Foto rechts 50 %, Verlauf von links; Band mit Variablen der anderen Darstellung; `.home-band .icon-badge` gold, `.home-band .tile-value` 34 px in `--accent-text`). Test grün.
- [ ] Commit.

### Task 2: Karte „Als Nächstes“
**Files:** Modify `public/js/employee.js`, `public/employee.html` (Container `#eaNext`), `public/css/style.css`; Tests `test/mitarbeiter-start-farbe-ui.test.js`, Anpassung `test/mitarbeiter-start-events-ui.test.js`, `test/eventabschluss-ui.test.js`
**Consumes:** `data.week` aus `/api/eventabschluss/mine` (sortiert nach eigenem Beginn), `eaWhen`, `eaTime`, `eaSpan`, `escHtml`, `eaLink`.
**Produces:** `eaNextCard(e, openIds) -> string` (HTML `.ea-next`), Liste `#eaWeekList` ohne das erste Event.
- [ ] Test: Karte `.ea-next` mit „Als Nächstes“, Tag, Uhrzeit des eigenen Beginns, Name, Ort samt Maps-Link „Route öffnen“, Team ohne die Person selbst, Kunde, Getränke ohne Pauschalen, Ende; zweites Event als `details.week-row` in `#eaWeekList`, erstes dort nicht; Event ohne Anschrift zeigt keinen „Route öffnen“-Knopf; bei nur einem Event kein Leertext. Läuft rot.
- [ ] `eaNextCard` umsetzen, `loadEvents` nutzt es, Leertext nur bei leerer Woche. Bestehende Tests auf die Karte umstellen. Grün.
- [ ] Commit.

### Task 3: Anleitung, Doku, Gesamtlauf
- [ ] `Anleitung Mitarbeiter/quelle/src.html` (Startseite, Deine Events), Screenshots über `cap.js` neu, PDF bauen (README der Anleitung).
- [ ] `CLAUDE.md` Mitarbeiter-Startseite und Design-Abschnitt ergänzen, `STATIC_CACHE` erhöht.
- [ ] `npm test` grün, Screenshots 390 und 1280 in Hell und Dunkel ansehen, Commit, Push.
