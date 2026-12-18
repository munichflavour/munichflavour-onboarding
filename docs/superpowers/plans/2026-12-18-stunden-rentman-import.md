# Stunden aus Rentman übernehmen: Bauplan

**Ziel:** Abrechnung nur für Admins und Knopf „Aus Rentman übernehmen“ in der Stundenerfassung.
**Entwurf:** `docs/superpowers/specs/2026-12-18-stunden-rentman-import-design.md`
**Ausführung:** inline, TDD, ein Review des ganzen Branches am Ende.

## Feste Vorgaben

- Keine Gedankenstriche in Texten, Commits, PR. Texte aus Sicht der Nutzer.
- Tests nur mit erfundenen Daten. Kein Rentman-Token in Code, Logs, Fehlermeldungen.
- Gesetzliche Pause: `R.minPause(brutto)` (über 360 min 30, über 540 min 45), eingetragene Pause, wenn größer.
- Nach Änderungen in `public/` `STATIC_CACHE` in `public/sw.js` erhöhen.
- Rentman nur lesen, nur `GET /timeregistration`.

## Task 1: Abrechnung nur für Admins

Dateien: `modules/stunden/store.js`, `modules/stunden/index.js`, Test `test/stunden-abrechnung.test.js`.

- `store.live()` = `enabled() || setting('stunden_abrechnung') === '1'`; `store.setAbrechnung(on)`: an wie `setEnabled(true)`
  ohne `stunden_aktiv` (Probe löschen, `live_since` und Startbuchungen beim ersten Mal); aus: nur Einstellung `'0'`.
- `probeNow`, `floorOf`, `dueMonth`, `bookManual`, `adminVisible`, PDF-Probe: `live()` statt `enabled()`.
  `visibleTo` und Erinnerungen bleiben am Schalter.
- `PUT /api/admin/stunden/abrechnung` `{ enabled: bool }` nur Inhaber; Status liefert `abrechnung`.
- Tests: Abrechnung an → Mitarbeiter 404 auf `/api/me/stunden`, `/api/me` `stunden: false`; Monat nicht Probe (alle Mitarbeiter
  mit Art in der Liste); Freigabe bucht ins Konto; Admin mit Freigabe Personal sieht die Seite; Nicht-Inhaber 403 auf den Schalter;
  später Schalter an behält `live_since`.

## Task 2: Rentman-Zugang und Import

Dateien: `modules/stunden/rentman.js`, `modules/stunden/rentmanImport.js`, `modules/stunden/schema.js` (Migration `st_import`),
`modules/stunden/index.js` (`POST /api/admin/stunden/rentman?month=`), Test `test/stunden-rentman-import.test.js`.

- `rentman.js`: `fetchTimes(fromDay, toDayExcl)` über `GET /timeregistration` mit `start[gte]`/`start[lt]`, seitenweise.
- `st_import(rentman_id TEXT PRIMARY KEY, entry_id, user_id, month, hash, entry_updated_at, at)`.
- Import `runImport({ month, rows, by, nowMs })` in einer Transaktion. Ergebnis
  `{ neu, angepasst, entfernt, unveraendert, uebersprungen: [{ name, day, grund }], ohneKonto: [name], andereArten: n }`.
- Event-Zuordnung: Einteilung mit größter Überschneidung; sonst Kommentar gegen Event-, Kunden- und Ortsnamen der Events des Tags
  (Wörter ab 3 Zeichen, ohne Füllwörter wie event, tag, gmbh, co, kg, se); sonst Sonstiges mit Kommentar (höchstens 60 Zeichen).
- Kommentar: HTML entfernen, Leerzeichen zusammenfassen; als `label` gespeichert (auch bei Event).
- Tests: neu angelegt mit Pflichtpause; Einteilung gewinnt; Kommentar findet Kunden; Sonstiges mit Kommentar; ohne Konto;
  Urlaub gezählt; zweiter Lauf unverändert; in Rentman geändert → angepasst; in Rentman gelöscht → entfernt;
  in der App geändert → bleibt; Überschneidung übersprungen; freigegebener Monat 409; Probe 409; Rentman-Fehler 502 ohne Token.

## Task 3: Oberfläche und Doku

Dateien: `public/js/stunden-admin.js`, `public/css/style.css` (falls nötig), `public/sw.js`, CLAUDE.md, Test
`test/stunden-admin-ui.test.js` (neue Fälle).

- Inhaber: unter dem Schalter „Abrechnung ohne Mitarbeiter“ mit Bestätigung.
- Monatsansicht (live, nicht freigegeben): Knopf „Aus Rentman übernehmen“ mit Bestätigung, danach Ergebnis-Kasten.
- Event-Einträge zeigen den Kommentar als zweite Zeile.
- UI-Test: Knopf sichtbar, Ergebnis wird angezeigt, Kommentar sichtbar. Screenshots 390 und 1280.
