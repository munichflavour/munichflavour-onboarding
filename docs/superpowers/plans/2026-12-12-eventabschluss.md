# Eventabschluss digital Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eingeteilte Mitarbeiter füllen die Eventabschluss-Checkliste in der App aus, der Inhaber bekommt pro Event eine Zusammenfassung für die Rechnung, Mitarbeiter sehen ihre Events der Woche.

**Architecture:** Neues Modul `modules/eventabschluss/` im Portal (wie `modules/anfragen`): eigene Migrationen, ein Rentman-Leser (nur GET über `modules/catering/rentman.js`), ein Abgleich, der Rentman-Daten alle 15 Minuten in eigene Tabellen schreibt, reine Logik für Sichtbarkeit, Abgabe und Zusammenfassung, Routen für Mitarbeiter und Admin, eine Formularseite und Bausteine auf beiden Startseiten.

**Tech Stack:** Node/Express, better-sqlite3, node:test, Playwright, Vanilla-JS im Browser.

**Spec:** `docs/superpowers/specs/2026-12-12-eventabschluss-design.md`

## Global Constraints

- Keine Gedankenstriche (lang oder halbgeviert) in Texten, Oberflächen, Commits.
- Rentman nur lesend über `get`/`getAll` aus `modules/catering/rentman.js`, Token `RENTMAN_API` nie ausgeben.
- Alle Zeiten in Europe/Berlin. Speichern als ISO-UTC.
- Nur bestätigte Projekte (Statusname `bestätigt`, ohne Groß-/Kleinschreibung, englisch `confirmed`), einmal bestätigt bleibt bestätigt (`events.confirmed_seen = 1`), Status mit `abgesagt`/`storniert`/`cancel` entfernt offene Listen.
- Eine Liste pro Projekt. Ausfüllbar ab Beginn der spätesten Einteilung, „offen“ ab Ende der spätesten Einteilung, nur Events mit Ende am oder nach `settings.eventabschluss_ab` (Datum JJJJ-MM-TT, beim ersten Start gesetzt).
- Erste Abgabe gewinnt (Server), danach nur Admin ändert. Abgabe speichert Schnappschuss (Name, Nummer, Datum, Zeiten).
- Mitarbeiter sehen nur Events, für die ihre Rentman-Person (`users.rentman_crew_id`) aktuell eingeteilt ist, geprüft auf dem Server.
- Design „Bar-Karte“, Farben nur über Variablen, hell und dunkel, ein Gold-Knopf pro Ansicht, offene Punkte mit goldener Leiste.
- Nach `public/`-Änderungen `STATIC_CACHE` in `public/sw.js` erhöhen. Mitarbeiteransicht geändert: Anleitung neu bauen.
- Keine echten Namen oder Kunden in Tests.

## Review Focus

1. Rentman liefert Einteilungen ohne eigene Zeiten: dann Zeiten der Funktion, sonst des Projekts; Event ohne jede Zeit wird übersprungen, nicht als Fehler.
2. Abfahrt nach Mitternacht (01:15 nach 16:30) zählt als nächster Tag; Stunden stimmen auch an der Zeitumstellung (Ende Oktober).
3. Zwei Abgaben fast gleichzeitig: genau eine gewinnt, die zweite bekommt 409 mit Name und Zeit der ersten.
4. Rentman nicht erreichbar oder ohne Token: Abgleich bricht ohne Datenverlust ab, Startseiten laden weiter (leere Bereiche statt Fehler).
5. Mitarbeiter ruft per Adresse ein fremdes Event auf: 404, keine Daten.

---

### Task 1: Datenbank und Rentman-Leser

**Files:**
- Create: `modules/eventabschluss/schema.js`, `modules/eventabschluss/rentmanCrew.js`
- Test: `test/eventabschluss-rentman.test.js`

**Interfaces:**
- Produces: `migrate(db)`; Tabellen `ea_crew(id TEXT PK, name, email)`, `ea_events(project_id TEXT PK, number, name, status_name, confirmed_seen INT, cancelled INT, first_start, last_start, last_end, gone INT, synced_at)`, `ea_assignments(project_id, crew_id, start, end, PRIMARY KEY(project_id, crew_id, start))`, `ea_reports(project_id TEXT PK, status TEXT CHECK IN ('offen','eingegangen','ohne'), data TEXT, snapshot TEXT, by_user INT, by_name, at, reason)`, `ea_history(id PK, project_id, action, by_user, by_name, at, before TEXT)`; Spalte `users.rentman_crew_id TEXT` (über `ensureColumn` in server.js oder in `migrate`).
- Produces: `normalizeRentman({ crew, crewRows, functions, projects, subprojects, statuses })` → `{ crew: [{id, name, email}], projects: [{id, number, name, statusName}], assignments: [{projectId, crewId, start, end}] }`; `fetchCrewData(from, to)` (async, nutzt `getAll`) liefert dasselbe Format.

- [ ] **Step 1: Test schreiben** `normalizeRentman`: Einteilung mit `crewmember: '/crew/7'`, `function: '/projectfunctions/3'`, Funktion mit `project: '/projects/12'`; eigene Zeiten bevorzugt, sonst Funktion, sonst Projekt; Einteilungen ohne Person (`crewmember: null`) fallen weg; Statusname kommt vom Unterprojekt; Crew-Name `displayname` oder `firstname lastname`, E-Mail klein. Migration: zweimal `migrate` ohne Fehler, Tabellen vorhanden.
- [ ] **Step 2:** `node --test test/eventabschluss-rentman.test.js` → FAIL (Modul fehlt).
- [ ] **Step 3: Implementieren.** `fetchCrewData` holt `/crew`, `/projectcrew`, `/projectfunctions`, `/projects`, `/subprojects`, `/statuses` mit `getAll` und gibt `normalizeRentman` zurück; Filter auf Zeitraum nach dem Normalisieren. Zusätzlich `diagnoseCrew()` → Feldnamen (nur Schlüssel, keine Werte) der ersten Zeile jeder Abfrage, für die Prüfung im Live-Betrieb.
- [ ] **Step 4:** Test → PASS. **Step 5:** Commit „Eventabschluss: Datenbank und Rentman-Leser“.

### Task 2: Abgleich und Zuordnung

**Files:**
- Create: `modules/eventabschluss/sync.js`
- Test: `test/eventabschluss-sync.test.js`

**Interfaces:**
- Consumes: Tabellen aus Task 1, Format von `normalizeRentman`.
- Produces: `applySync(db, data, nowMs)` (schreibt alles in einer Transaktion), `autoMatch(db)` → Anzahl neu zugeordneter Konten, `createSync(db, { fetch = fetchCrewData, now = Date.now })` → `{ run(): Promise<{ok, error?}>, start(): void }` (alle 15 Minuten, `unref`).

- [ ] **Step 1: Tests:**
  - bestätigtes Projekt landet mit `last_start`/`last_end` aus der spätesten Einteilung; unbestätigtes nicht; einmal bestätigt, danach Status „Abgerechnet“ bleibt es; Status „Abgesagt“ setzt `cancelled = 1`.
  - Einteilungen eines Projekts werden pro Lauf ersetzt (entfernte Person ist danach weg).
  - Projekt fehlt im neuen Lauf, ist aber im Abgleich-Zeitraum: `gone = 1`; eingegangene Listen bleiben unberührt.
  - `autoMatch`: Abgleich über `full_name` genau (ohne Groß-/Kleinschreibung und Leerzeichen am Rand), nur wenn eindeutig auf beiden Seiten; vorhandene Zuordnung wird nie überschrieben.
  - `run()` mit werfendem `fetch` → `{ok:false}`, Tabellen unverändert.
  - `settings.eventabschluss_ab` wird beim ersten `applySync` auf das Berliner Datum gesetzt, später nicht verändert.
- [ ] **Step 2:** FAIL. **Step 3:** Implementieren. **Step 4:** PASS. **Step 5:** Commit.

Ruling vorab: Portal-Konten haben keine E-Mail-Spalte, die Spec nennt E-Mail; die automatische Zuordnung nutzt daher nur den vollen Namen, die Hand-Zuordnung deckt den Rest.

### Task 3: Logik für Mitarbeiter, Abgabe, Zusammenfassung

**Files:**
- Create: `modules/eventabschluss/logic.js`
- Test: `test/eventabschluss-logic.test.js`

**Interfaces:**
- Produces:
  - `DRINKS` (fest: Bier, Radler, Spezi, Kola, Limo, Schorlen, Ice Tea, Balis, Wasser, Wein, Prosecco, Cremant mit Schlüsseln), `MIXED` (cocktails, smoothies, aperitifs), `ISSUES` (mehr_gaeste, barzeit, mehrverbrauch, technik, lieferung, beschwerde, sonstiges mit Texten aus der Spec).
  - `eventsForUser(db, userId, nowMs)` → `{ open: Event[], week: Event[] }`; `Event = { projectId, number, name, start, end, myStart, myEnd, fillable, isOpen, report: null|{status, byName, at} }`.
  - `eventForUser(db, userId, projectId, nowMs)` → `{ event, crew: [{crewId, name, start, end}] } | null`.
  - `validateReport(input)` → `{ ok, data?, error? }`; `data = { mixed:{...}, drinks:{...}, other:[{label, qty}], times:[{name, crewId|null, day:'JJJJ-MM-TT', arrive:'HH:MM', leave:'HH:MM'}], issues:{ any:bool, list:[keys], text } }`.
  - `hoursOf(day, arrive, leave)` → Minuten (Berliner Zeit, nächster Tag wenn leave ≤ arrive).
  - `submitReport(db, projectId, data, user, nowMs)` → `{ ok:true } | { conflict:{byName, at} }` (erste Abgabe gewinnt per `INSERT ... ON CONFLICT DO NOTHING` bzw. Update nur bei Status `offen`).
  - `summaryText(report)` → Text wie in der Spec (Nullwerte weg, Stunden je Person und zusammen, `H:MM h`).
- [ ] **Step 1: Tests:**
  - Sichtbarkeit: nur zugeordnete und eingeteilte Person; `fillable` ab `last_start`, `isOpen` ab `last_end`; Event vor `eventabschluss_ab` nie offen; `cancelled`/`gone` ohne Abgabe nicht in `open`; eingegangene nicht mehr in `open`.
  - `week`: bestätigte Events mit eigener Einteilung von heute 00:00 bis heute + 7 Tage (Berlin), nach Beginn sortiert.
  - `validateReport`: negative oder Kommazahlen → Fehler; leer → 0; `issues.any === true` ohne Text → Fehler „Bitte kurz beschreiben, was los war.“; Text > 2000 → Fehler; `other` > 10 → Fehler; Uhrzeit nicht `HH:MM` → Fehler.
  - `hoursOf('2026-12-12','16:30','01:15') === 525`; `hoursOf('2026-10-24','20:00','04:00') === 480` (Wanduhr-Differenz, siehe Ruling).
  - `submitReport` zweimal: zweiter bekommt `conflict` mit Name der ersten Person; Schnappschuss enthält Name, Nummer, Datum.
  - `summaryText` für ein Beispiel ergibt genau den erwarteten Text.
- [ ] **Step 2–5:** FAIL, implementieren, PASS, Commit.

Ruling: Stunden = Wanduhr-Differenz (in der Nacht der Zeitumstellung zählt die Uhr, nicht die physikalische Zeit). Test `hoursOf('2026-10-24','20:00','04:00') === 480`.

### Task 4: Routen

**Files:**
- Create: `modules/eventabschluss/index.js` (`mount(app, db, { requireAuth, requireAdmin, push })`)
- Modify: `server.js` (mount nach Anfragen, `ensureColumn('users','rentman_crew_id',...)`, Abgleich starten außer in Tests: `if (!process.env.PORTAL_DATA_DIR || process.env.EA_SYNC)`)
- Test: `test/eventabschluss-api.test.js` (mit `startPortal`, Daten per `applySync` direkt in die DB)

**Interfaces:**
- Mitarbeiter: `GET /api/eventabschluss/mine` → `eventsForUser`; `GET /api/eventabschluss/event/:id` → `eventForUser` + Liste (falls eingegangen, zum Lesen) oder 404; `POST /api/eventabschluss/event/:id` → 200 `{ok}` | 400 `{error}` | 403 (noch nicht ausfüllbar) | 404 | 409 `{error:'Schon ausgefüllt von X um HH:MM.', byName, at}`. Nach Erfolg Push an Admins „Abschlussliste eingegangen“, Text = Eventname, URL `/admin.html#eventabschluss`.
- Admin: `GET /api/admin/eventabschluss` → `{ open:[...], done:[...], unmatched:[{crewId,name}], counts:{ overdue, unmatched } }` (overdue = offen und Ende > 2 Tage her); `GET /api/admin/eventabschluss/:id` → Liste, Schnappschuss, Verlauf, `summary` (Text); `PUT /api/admin/eventabschluss/:id` (bearbeiten, Verlauf `geaendert` mit vorheriger Fassung); `POST .../:id/reopen`; `POST .../:id/close` `{reason}` (Pflicht); `GET /api/admin/rentman-crew` → Personen für die Auswahl; `PUT /api/admin/employees/:id/rentman` `{crewId|null}`; `POST /api/admin/eventabschluss/sync` (jetzt abgleichen); `GET /api/admin/eventabschluss/diagnose` → `diagnoseCrew()`.
- [ ] **Step 1: Tests:** Mitarbeiter A (zugeordnet, eingeteilt) sieht Event, B (nicht eingeteilt) bekommt 404 auf `event/:id` und POST; Abgabe A → 200, zweite Abgabe → 409 mit Name; Admin-Liste zeigt es unter `done`; reopen → wieder offen mit alten Daten; close ohne Grund → 400; Mitarbeiter auf Admin-Routen → 403; Verlauf `ea_history` hat den Eintrag `abgeschickt`; der Push geht über die an `mount` übergebene Funktion `notifyAdmins(title, body, url)` (server.js reicht `sendPushToAdmins` durch).
- [ ] **Step 2–5:** FAIL, implementieren, PASS, Commit.

### Task 5: Mitarbeiter-Oberfläche

**Files:**
- Create: `public/eventabschluss.html`, `public/js/eventabschluss.js` (Formular; Seite liegt im Portal `public/`, damit Kopfzeile, Theme und Service-Worker wie gewohnt greifen)
- Modify: `public/employee.html`, `public/js/employee.js` (Bereiche „Abschlussliste offen“ und „Deine Events“), `public/css/style.css`, `public/sw.js`
- Test: `test/eventabschluss-ui.test.js` (Playwright, 390 px und 1280 px)

- [ ] **Step 1: Tests:** Startseite zeigt „Abschlussliste offen“ mit Knopf „Jetzt ausfüllen“ und goldener Leiste; „Deine Events“ listet Events der Woche mit Zeit, heutiges ausfüllbares Event hat „Abschlussliste ausfüllen“; ohne Zuordnung kein Bereich „Deine Events“. Formular: Zeiten vorausgefüllt mit eingeteilten Personen, Zahlenfelder `inputmode="numeric"`, „Person hinzufügen“, „Ja“ zeigt die Punkte und das Textfeld, Abschicken mit Rückfrage, danach zurück zur Startseite und Liste weg; zweiter Mitarbeiter sieht danach „Schon ausgefüllt von …“. Entwurf bleibt nach Neuladen (localStorage Schlüssel `ea-entwurf-<id>`). Kein Seitenüberlauf bei 390 px.
- [ ] **Step 2–5:** FAIL, implementieren, PASS, Commit (mit `STATIC_CACHE` erhöht).

### Task 6: Admin-Oberfläche

**Files:**
- Modify: `public/admin.html`, `public/js/admin.js` (Startseite: Punkte „N Abschlusslisten offen“ und „N Personen aus Rentman ohne App-Konto“, Verwalten-Eintrag „Eventabschlüsse“, Unterseite `showTab('eventabschluss')`, Sprung `#eventabschluss`; Mitarbeiter-Karte: Auswahl „Rentman-Person“), `public/css/style.css` (inkl. `@media print` für die Zusammenfassung), `public/sw.js`
- Test: `test/eventabschluss-admin-ui.test.js`

- [ ] **Step 1: Tests:** Startseiten-Punkt erscheint bei überfälliger Liste und führt zur Unterseite; Unterseite zeigt „Offen“ und „Eingegangen“ mit Suche; Zusammenfassung zeigt den Text aus `summaryText`, „Zusammenfassung kopieren“ legt ihn in die Zwischenablage, „Drucken oder als PDF“ ruft `window.print`; „Wieder öffnen“ und „Ohne Liste schließen“ (mit Grund) wirken; Mitarbeiter-Verwaltung setzt die Rentman-Person, danach sieht der Mitarbeiter seine Events.
- [ ] **Step 2–5:** FAIL, implementieren, PASS, Commit.

### Task 7: Doku und Anleitung

**Files:**
- Modify: `CLAUDE.md` (Modul, Tabellen, Regeln), `README.md` (Abgleich, keine neue Variable nötig), `Anleitung Mitarbeiter/quelle/src.html` und `cap.js` (Kapitel „Nach dem Event: Abschlussliste“, Absatz „Deine Events“, Screenshots), neue PDF und HTML.
- [ ] Anleitung nach `quelle/README.md` bauen, PDF ansehen, `npm test` ganz grün, Commit.
