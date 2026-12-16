# Einsätze in der App, Teil 1: Bauplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Freigeschaltete Mitarbeiter beantworten Rentman-Verfügbarkeitsanfragen in der App (je Tag), bekommen Pushes zur
Einteilung, sehen 3 Monate Einsätze mit Funktion und Bemerkung und können Einsätze mit Grund absagen; Admins sehen und
entscheiden alles in „Verfügbarkeiten“.

**Architecture:** Neues Modul `modules/einsatz/` mit eigenen Tabellen `ei_*`, eigenem Rentman-Zugang (lesen plus
Verfügbarkeit schreiben, feste Pfadliste) und einem 5-Minuten-Lauf (Einladungen lesen, Schreib-Warteschlange, Pushes zur
Einteilung, Absagen in Rentman erledigt). Der vorhandene Abgleich (`modules/eventabschluss/sync.js`) liest Einteilungen
90 Tage voraus und speichert Funktion und Crew-Bemerkung. Freischaltung je Mitarbeiter über `user_programs` Schlüssel `einsatz`.

**Tech Stack:** Node/Express, better-sqlite3, vanilla JS, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-einsatz-verfuegbarkeit-design.md`

## Global Constraints

- Nur Mitarbeiterkonten mit `user_programs.program = 'einsatz'` (und `left_at IS NULL`) sehen Neues oder bekommen neue Pushes.
- Schalter heißt in der Oberfläche „Einsätze in der App (Test)“, keine Kachel auf der Mitarbeiter-Startseite.
- Rentman-Schreiben nur `POST /crew/{id}/crewavailability`, `PUT /crewavailability/{id}`, `DELETE /crewavailability/{id}`
  (DELETE nur für ids aus `ei_avail`), Status `B` verfügbar, `N` nicht verfügbar; Bemerkung beginnt mit „Über die Munich-Flavour-App“.
- Kein POST-Wiederholen nach unsicherer Antwort: erst `GET /crew/{id}/crewavailability` und eigenen Eintrag suchen.
- `remark_planner` wird nie gelesen oder gespeichert. Token und Namen nie in Logs.
- Absagen bis 48 Stunden vor Beginn der eigenen Einteilung; Grund Pflicht (10 bis 500 Zeichen); Büronummer aus `BUERO_TELEFON`.
- Einteilungen 90 Tage voraus; Kunde, Ort, Getränke weiter 14 Tage.
- Mehrtägig: Zeitraum über 24 Stunden wird je Kalendertag (Europe/Berlin) geteilt, ein Stück ab 00:00 bis höchstens 06:00 gehört zum Vortag.
- Keine Gedankenstriche, Farben nur über Variablen, `STATIC_CACHE` erhöhen, Tests mit erfundenen Daten.
- Während des Tests kein Eintrag in `lib/neuigkeiten.js` und keine Anleitung (Spec Abschnitt 6, geht CLAUDE.md vor).

## Review Focus

1. Pilot wird eingeschaltet, obwohl schon Einteilungen bestehen: keine Flut „Du bist eingeteilt“ (erste Sicht still merken).
2. Rentman-Abgleich schlägt fehl oder liefert leer: keine „nicht mehr eingeteilt“-Pushes, keine Löschungen in Rentman.
3. Verfügbarkeits-Einladung ohne `function`: Karte zeigt Zeitraum und Nachricht statt Projekt, Admin-Gruppe „Ohne Projekt“.
4. Antwort ändert sich, während der Schreibversuch noch fehlschlägt: der zuletzt gewählte Status landet in Rentman (ein Eintrag, nicht zwei).
5. Mitarbeiter versucht, eine fremde Einladung oder fremde Absage zu beantworten oder zurückzuziehen: 404.

---

### Task 1: Abgleich 90 Tage, Funktion und Crew-Bemerkung

**Files:** Modify `modules/eventabschluss/rentmanCrew.js`, `modules/eventabschluss/sync.js`, `modules/eventabschluss/schema.js`,
`modules/eventabschluss/logic.js`; Test `test/einsatz-abgleich.test.js`

**Interfaces:**
- Produces: `normalizeRentman(...)` liefert je Einteilung zusätzlich `functionName` (Funktion `name`) und `remark`
  (projectcrew `remark`, sonst Funktion `remark_crew`, sonst null). Migration 7: `ea_assignments.function_name`, `ea_assignments.crew_remark`.
- Produces: `eventsForUser(db, userId, nowMs, { days = 7, hide = new Set() } = {})`; jedes Event in `week` hat `fn` und `remark` (eigene Einteilung).

- [ ] Test: Einteilung in 60 Tagen landet in `ea_assignments` mit `function_name` und `crew_remark`; `remark_planner` nirgends gespeichert; Material/Kontakte weiter nur bis 14 Tage (`refreshContacts` fragt Event in 30 Tagen nicht an).
- [ ] Test: `eventsForUser(..., { days: 90 })` enthält das Event in 60 Tagen mit `fn`, `remark`; ohne Option nicht; `hide` blendet Projekt aus.
- [ ] Fehlschlag sehen, umsetzen (`ASSIGN_AHEAD_DAYS = 90`, `DETAIL_AHEAD_DAYS = 14`), grün, ganze Eventabschluss-Tests grün, Commit.

### Task 2: Modul-Gerüst, Tabellen, Tage teilen, Freischaltung

**Files:** Create `modules/einsatz/schema.js`, `modules/einsatz/days.js`, `modules/einsatz/index.js`; Modify `server.js`
(PROGRAMS `einsatz`, mount), `public/js/admin.js` (EMPLOYEE_PROGRAMS), `public/js/employee.js` (keine Kachel); Test `test/einsatz-grundlagen.test.js`

**Interfaces:**
- Produces: `splitDays(startIso, endIso) -> [{ day: 'YYYY-MM-DD', start, end }]`.
- Produces tables: `ei_invitations(id PK TEXT, crew_id, type, start, end, expiration, remark, function_id, function_name, project_id, project_name, project_number, rentman_answer 'yes'|'no'|NULL, rentman_answered_at, first_seen, last_seen, gone INTEGER, pushed_at)`,
  `ei_avail(id PK AUTOINC, crew_id, start, end, status 'B'|'N', remark, rentman_id, state 'pending'|'ok'|'error'|'unsure'|'delete'|'deleted', tries, last_error, updated_at)`,
  `ei_answers(invitation_id, user_id, day, start, end, answer 'yes'|'no', note, answered_at, avail_id, PK(invitation_id, user_id, day))`,
  `ei_cancellations(id PK AUTOINC, project_id, crew_id, user_id, start, end, reason, state 'angefragt'|'zurueckgezogen'|'bestaetigt'|'abgelehnt', created_at, decided_by, decided_at, admin_note, avail_id, rentman_cleared_at)`,
  `ei_notified(user_id, project_id, fp, first_start, PK(user_id, project_id))`, `ei_meta(key PK, value)`.
- Produces: `isPilot(db, userId) -> boolean`; `mount(app, db, { requireAuth, requireAdmin, push, isOwner })` returns `{ jobs, hooks }`
  with `hooks.mineOptions(userId) -> { days, hide }` and `hooks.cancelled(projectId, userId) -> boolean`.
  Testhaken: `app.locals.einsatzNow`, `einsatzPush(to, title, body, url)`, `einsatzRentman` (Ersatz für den Rentman-Zugang), `einsatzJobs`.

- [ ] Tests: `splitDays` bis 24 h ein Stück; Sa 10:00 bis Mo 18:00 drei Tage; Fr 18:00 bis So 02:00 zwei Tage (Nacht zählt zum Samstag); Sommerzeitwechsel korrekt.
- [ ] Test: `PUT /api/admin/employees/:id/programs { programs: ['einsatz'] }` klappt, `isPilot` true; Admin-Konto nie Pilot; `/api/eventabschluss/mine` liefert für Pilot 90 Tage, sonst 7.
- [ ] Umsetzen, grün, Commit.

### Task 3: Rentman-Zugang und Prüfseite (Schritt 0)

**Files:** Create `modules/einsatz/rentman.js`; Modify `modules/einsatz/index.js`; Test `test/einsatz-rentman.test.js`

**Interfaces:**
- Produces: `fetchInvitations() -> raw rows`, `fetchFunction(id) -> { projectId, name } | null`, `fetchProject(id) -> { name, number } | null`,
  `listAvailability(crewId) -> rows`, `createAvailability(crewId, { start, end, status, remark }) -> { id }`,
  `updateAvailability(id, body)`, `deleteAvailability(id)`. Pfadprüfung lehnt alles andere ab (Fehler 405/400).
- Produces routes (nur Inhaber, `isOwner`): `GET /api/admin/einsatz/diagnose` (Anzahl je Art, Feldnamen, wie viele mit Funktion,
  wie viele passen zu Konten; keine Namen) und `POST /api/admin/einsatz/diagnose/schreibtest` (Eintrag am 01.01.2000 10 bis 11 Uhr Status O
  bei der Rentman-Person des ersten Pilot-Kontos anlegen, in der Liste finden, löschen; Antwort `{ ok, steps }`).

- [ ] Tests mit gefälschtem `fetch`: Pfad `/projects/1` mit DELETE abgelehnt; Fehlertext ohne Token; unsichere POST-Antwort setzt `unsicher`.
- [ ] Test: Diagnose für anderen Admin 403; Schreibtest ohne Pilot 409; mit Ersatz-Zugang `ok: true` und Löschen aufgerufen.
- [ ] Umsetzen, grün, Commit.

### Task 4: Einladungen lesen, Antworten, Schreiben nach Rentman

**Files:** Create `modules/einsatz/invitations.js`, `modules/einsatz/writer.js`; Modify `modules/einsatz/index.js`; Test `test/einsatz-anfragen.test.js`

**Interfaces:**
- Produces: `applyInvitations(db, rows, nowMs, lookup)` (lookup: `{ fn(id), project(id) }` async; nur `type = availability`, `end` nach jetzt minus 7 Tage;
  fehlende als `gone = 1`), `writeAvail(db, rentman, nowMs)` (verarbeitet `ei_avail` pending/error/unsure/delete).
- Produces routes: `GET /api/einsatz/anfragen` (Pilot; offene Karten mit `days`), `PUT /api/einsatz/anfragen/:id { answers: [{ day, answer }], note }`.
- Push „Hast du Zeit?“ mit Text `<Projekt oder „Verfügbarkeitsanfrage“>, <Tag Datum>, <von> bis <bis> Uhr`, Link `/employee.html`, nur für neue (erste Sicht in diesem Lauf) Einladungen an Pilot-Konten ohne Rentman-Antwort.

- [ ] Tests: Pilot sieht Karte (Tage aus `splitDays`), Nicht-Pilot 403, fremde Einladung 404, abgelaufene weg; Antwort je Tag legt `ei_avail` an und ruft `createAvailability` mit B/N und Bemerkung; Umstellen ruft `updateAvailability` mit derselben id; Fehler bleibt `error` und der nächste Lauf versucht neu; unsicher sucht erst in `listAvailability`; Einladung verschwindet vor Beginn: `deleteAvailability`; fehlgeschlagenes Lesen ändert nichts; Push nur einmal.
- [ ] Umsetzen, grün, Commit.

### Task 5: Pushes zur Einteilung

**Files:** Create `modules/einsatz/notify.js`; Modify `modules/einsatz/index.js`; Test `test/einsatz-einteilung.test.js`

**Interfaces:**
- Produces: `notifyAssignments(db, nowMs, send) -> Promise<number>`. Fingerabdruck je (Pilot, Projekt): sortierte `start|end`-Paare.
  Erste Sicht eines Pilots (`ei_meta` Schlüssel `seed:<userId>`) still merken; Nicht-Pilot: Schlüssel und `ei_notified` löschen.
  Texte: „Du bist eingeteilt“ / „<Projekt>, <Tag Datum>, <Funktion>, <von> bis <bis> Uhr“; „Zeit geändert“; „Du bist nicht mehr eingeteilt“ / „<Projekt>, <Tag Datum>“.
  Nur bestätigte, nicht abgesagte Events mit Beginn in der Zukunft. Kein Austragen-Push bei bestätigter Absage.

- [ ] Tests: Einschalten still; neue Einteilung ein Push; gleiche Lage kein zweiter; Zeit geändert; ausgetragen; nach bestätigter Absage kein Push; Nicht-Pilot nichts.
- [ ] Umsetzen, grün, Commit.

### Task 6: Einsatz absagen

**Files:** Create `modules/einsatz/cancel.js`; Modify `modules/einsatz/index.js`, `modules/eventabschluss/index.js` (hooks in `/mine` und Erinnerung), `server.js`; Test `test/einsatz-absage.test.js`

**Interfaces:**
- Routes: `POST /api/einsatz/absage { projectId, reason }`, `DELETE /api/einsatz/absage/:id`, `GET /api/admin/einsatz/absagen`,
  `POST /api/admin/einsatz/absage/:id { decision: 'bestaetigt'|'abgelehnt', note }`.
- Pushes: an `admins` „Absage angefragt“ / „<Name> möchte <Projekt> am <Tag Datum> absagen.“ (Link `/admin.html#verfuegbarkeiten`);
  an den Mitarbeiter „Absage bestätigt“ / „<Projekt> am <Tag Datum>: Du bist ausgetragen.“ bzw. „Absage abgelehnt“ / „<Projekt> am <Tag Datum>: <Notiz oder ‚Du bleibst eingeteilt.‘>“.
- Bestätigt: `ei_avail` Status N über den eigenen Zeitraum; Projekt in `hooks.mineOptions(...).hide`; `rentman_cleared_at` setzt der Lauf, sobald keine Einteilung mehr da ist.
- `GET /api/eventabschluss/mine` liefert für Pilot zusätzlich `cancel: { [projectId]: { id, state } }`, `cancelUntil` je Event (Beginn minus 48 h) und `officePhone`.

- [ ] Tests: unter 48 h 409; Grund zu kurz 400; nicht eingeteilt 404; doppelt 409; zurückziehen nur eigene und nur angefragt; Entscheidung schreibt Pushes; bestätigt legt N-Eintrag an und blendet aus; Vorschläge enthalten „Ich kann“-Personen derselben Einladung, die nicht eingeteilt sind; Erinnerung „Abschlussliste ausfüllen“ übergeht bestätigte Absage.
- [ ] Umsetzen, grün, Commit.

### Task 7: Admin „Verfügbarkeiten“ und Hinweise

**Files:** Modify `modules/einsatz/index.js`, `public/admin.html`, `public/js/admin.js`, `public/css/style.css`; Test `test/einsatz-admin-ui.test.js`

**Interfaces:**
- `GET /api/admin/einsatz/uebersicht` → `{ projects: [{ key, name, number, start, end, expiration, days: [{ day, yes, no, open }], people: [{ name, hasAccount, answers: [{ day, answer, source: 'app'|'rentman' }], note, at, sync: 'ok'|'pending'|'error' }] }], cancellations: [...] }`.
- `GET /api/admin/einsatz/count` → `{ decide, decideUrgent, clear, writeErrors }`; `POST /api/admin/einsatz/retry`.
- Startseite: „N Absagen zu entscheiden“ (gold, rot unter 72 h), „N Absagen in Rentman austragen und neu einplanen“ (rot), „N Antworten nicht an Rentman übertragen“ (rot); Kachel „Verfügbarkeiten“ in Events nach Eventabschlüssen; Unterseite `#verfuegbarkeiten`; nur für den Inhaber „Rentman-Verbindung prüfen“.

- [ ] Playwright-Test: Hinweise erscheinen und führen zur Unterseite; Absage bestätigen; Zähler je Tag sichtbar; 390 px und 1280 px, hell und dunkel ansehen.
- [ ] Umsetzen, grün, Commit.

### Task 8: Mitarbeiteransicht

**Files:** Modify `public/employee.html`, `public/js/employee.js`, `public/css/style.css`, `public/sw.js`; Test `test/einsatz-mitarbeiter-ui.test.js`

- Unter „Zu erledigen“ `#einsatzTodo`: Karte je Anfrage (Projekt oder „Verfügbarkeitsanfrage“, Zeitraum, Funktion, Frist, Nachricht), je Tag „Ich kann“ / „Ich kann nicht“, bei mehreren Tagen „Ich kann alle Tage“, Notiz, nach Antwort Zusammenfassung und „Ändern“; zählt in `todoCounts.einsatz`, bis jeder Tag beantwortet ist.
- „Deine Events“ für Pilot 3 Monate, Leertext „In den nächsten 3 Monaten bist du für kein Event eingeplant.“, Funktion und Bemerkung in Karte und Zeilen, „Einsatz absagen“ (Fenster mit Grund), „Absage angefragt, du bist weiter eingeteilt“ mit „Zurückziehen“, unter 48 h „Kurzfristig? Bitte ruf im Büro an.“ mit Nummer.
- Ohne Pilot exakt wie heute.

- [ ] Playwright-Test: Pilot beantwortet zweitägige Anfrage, ändert, sagt Einsatz ab, zieht zurück; Nicht-Pilot sieht nichts Neues. Screenshots 390/1280 hell/dunkel ansehen.
- [ ] Umsetzen, grün, `STATIC_CACHE` erhöhen, Commit.

### Task 9: Doku, ganze Suite, Review

- [ ] CLAUDE.md: Abschnitt **Einsätze** (Modul, Tabellen, Freischaltung, Prüfseite, `BUERO_TELEFON`), `README.md` Variable `BUERO_TELEFON`.
- [ ] `npm test` ganz grün; Review des Branches; dann den Inhaber einmal wegen Veröffentlichen fragen.
